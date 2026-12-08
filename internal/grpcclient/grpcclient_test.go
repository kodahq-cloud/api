package grpcclient

import (
	"context"
	"net"
	"strings"
	"testing"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/tlsconfig"
	"google.golang.org/grpc"
	"google.golang.org/grpc/reflection"
	"google.golang.org/grpc/reflection/grpc_reflection_v1"
)

func TestParseProtoFiles(t *testing.T) {
	protoSrc := `
syntax = "proto3";
package demo.v1;

service Greeter {
  rpc SayHello (HelloRequest) returns (HelloReply);
  rpc StreamReplies (HelloRequest) returns (stream HelloReply);
}

message HelloRequest {
  string name = 1;
  int32 count = 2;
  repeated string tags = 3;
}

message HelloReply {
  string message = 1;
}
`
	client := NewClient(nil)
	res, err := client.ParseProto(protoSrc)
	if err != nil {
		t.Fatalf("ParseProto failed: %v", err)
	}
	if len(res.Services) != 1 {
		t.Fatalf("expected 1 service, got %d", len(res.Services))
	}
	svc := res.Services[0]
	if svc.Name != "demo.v1.Greeter" {
		t.Fatalf("unexpected service name %q", svc.Name)
	}
	if len(svc.Methods) != 2 {
		t.Fatalf("expected 2 methods, got %d", len(svc.Methods))
	}
	if svc.Methods[0].FullMethod != "/demo.v1.Greeter/SayHello" || svc.Methods[0].ServerStreaming {
		t.Fatalf("unexpected method[0]: %+v", svc.Methods[0])
	}
	if !svc.Methods[1].ServerStreaming {
		t.Fatalf("expected method[1] to be server streaming")
	}
	if !strings.Contains(svc.Methods[0].SampleInput, `"name"`) {
		t.Fatalf("expected sample input to contain name field, got %s", svc.Methods[0].SampleInput)
	}
}

func TestReflectAndInvokeLiveServer(t *testing.T) {
	lis, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	srv := grpc.NewServer()
	reflection.Register(srv)
	go func() {
		_ = srv.Serve(lis)
	}()
	defer srv.Stop()

	client := NewClient(nil)
	// Query reflection directly using grpc_reflection_v1 as a smoke test on live server
	conn, err := dialTarget(lis.Addr().String(), false, tlsconfig.Options{})
	if err != nil {
		t.Fatalf("dialTarget: %v", err)
	}
	defer conn.Close()

	files, err := fetchReflectionV1(context.Background(), conn)
	if err != nil {
		t.Fatalf("fetchReflectionV1: %v", err)
	}
	if len(files) == 0 {
		t.Fatalf("expected reflection file descriptors, got 0")
	}
	res, err := client.ReflectServices(domain.GrpcReflectRequest{Target: lis.Addr().String()})
	if err != nil {
		t.Fatalf("ReflectServices: %v", err)
	}
	_ = res
	_ = grpc_reflection_v1.ServerReflection_ServiceDesc
}
