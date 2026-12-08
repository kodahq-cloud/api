package grpcclient

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/tlsconfig"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/metadata"
	rpbv1 "google.golang.org/grpc/reflection/grpc_reflection_v1"
	rpbv1alpha "google.golang.org/grpc/reflection/grpc_reflection_v1alpha"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protodesc"
	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/reflect/protoregistry"
	"google.golang.org/protobuf/types/descriptorpb"
	"google.golang.org/protobuf/types/dynamicpb"
)

// Emitter pushes streaming gRPC events to the frontend.
type Emitter func(eventName string, data any)

// Client executes native gRPC reflection and dynamic RPC invocations.
type Client struct {
	emit Emitter
}

// NewClient creates a new native gRPC client.
func NewClient(emit Emitter) *Client {
	return &Client{emit: emit}
}

func (c *Client) emitEvent(name string, payload any) {
	if c.emit != nil {
		c.emit(name, payload)
	}
}

func normalizeTarget(target string) (string, bool) {
	t := strings.TrimSpace(target)
	useTLS := false
	if strings.HasPrefix(t, "grpcs://") {
		useTLS = true
		t = strings.TrimPrefix(t, "grpcs://")
	} else if strings.HasPrefix(t, "https://") {
		useTLS = true
		t = strings.TrimPrefix(t, "https://")
	} else if strings.HasPrefix(t, "grpc://") {
		t = strings.TrimPrefix(t, "grpc://")
	} else if strings.HasPrefix(t, "http://") {
		t = strings.TrimPrefix(t, "http://")
	}
	t = strings.TrimSuffix(t, "/")
	return t, useTLS
}

func dialTarget(target string, useTLS bool, tlsOpts tlsconfig.Options) (*grpc.ClientConn, error) {
	cleanTarget, inferredTLS := normalizeTarget(target)
	if cleanTarget == "" {
		return nil, errors.New("gRPC target host:port is required")
	}
	if inferredTLS {
		useTLS = true
	}

	var creds credentials.TransportCredentials
	if useTLS {
		tlsCfg, err := tlsconfig.Build(tlsOpts)
		if err != nil {
			return nil, err
		}
		creds = credentials.NewTLS(tlsCfg)
	} else {
		creds = insecure.NewCredentials()
	}

	return grpc.NewClient(cleanTarget, grpc.WithTransportCredentials(creds))
}

// ParseProto parses .proto text content and returns discovered services and methods.
func (c *Client) ParseProto(protoContent string) (*domain.GrpcReflectResponse, error) {
	files, err := ParseProtoFiles(protoContent)
	if err != nil {
		return nil, err
	}
	return filesToReflectResponse(files), nil
}

// ReflectServices queries a gRPC server's reflection service to discover services and methods.
func (c *Client) ReflectServices(req domain.GrpcReflectRequest) (*domain.GrpcReflectResponse, error) {
	conn, err := dialTarget(req.Target, req.UseTLS, tlsconfig.Options{
		VerifySSL:            req.VerifySSL,
		CACertPEM:            req.CACertPEM,
		ClientCertPEM:        req.ClientCertPEM,
		ClientKeyPEM:         req.ClientKeyPEM,
		ClientCertPassphrase: req.ClientCertPassphrase,
	})
	if err != nil {
		return nil, err
	}
	defer conn.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if len(req.Metadata) > 0 {
		ctx = metadata.NewOutgoingContext(ctx, metadata.New(req.Metadata))
	}

	files, err := fetchReflectionFiles(ctx, conn)
	if err != nil {
		return nil, err
	}
	return filesToReflectResponse(files), nil
}

// Invoke executes a unary or server-streaming gRPC call using either .proto content or server reflection.
func (c *Client) Invoke(req domain.GrpcInvokeRequest) (*domain.GrpcInvokeResponse, error) {
	startTime := time.Now()
	conn, err := dialTarget(req.Target, req.UseTLS, tlsconfig.Options{
		VerifySSL:            req.VerifySSL,
		CACertPEM:            req.CACertPEM,
		ClientCertPEM:        req.ClientCertPEM,
		ClientKeyPEM:         req.ClientKeyPEM,
		ClientCertPassphrase: req.ClientCertPassphrase,
	})
	if err != nil {
		return &domain.GrpcInvokeResponse{
			GrpcCode:   int(codes.Unavailable),
			StatusText: codes.Unavailable.String(),
			Error:      err.Error(),
			Body:       fmt.Sprintf(`{"error": %q}`, err.Error()),
			Headers:    map[string]string{},
			Trailers:   map[string]string{},
			TimeMs:     time.Since(startTime).Milliseconds(),
		}, nil
	}
	defer conn.Close()

	timeout := 30 * time.Second
	if req.TimeoutMs > 0 {
		timeout = time.Duration(req.TimeoutMs) * time.Millisecond
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()

	if len(req.Metadata) > 0 {
		ctx = metadata.NewOutgoingContext(ctx, metadata.New(req.Metadata))
	}

	var files *protoregistry.Files
	if strings.TrimSpace(req.ProtoContent) != "" {
		files, err = ParseProtoFiles(req.ProtoContent)
		if err != nil {
			return &domain.GrpcInvokeResponse{
				GrpcCode:   int(codes.InvalidArgument),
				StatusText: codes.InvalidArgument.String(),
				Error:      err.Error(),
				Body:       fmt.Sprintf(`{"error": %q}`, err.Error()),
				Headers:    map[string]string{},
				Trailers:   map[string]string{},
				TimeMs:     time.Since(startTime).Milliseconds(),
			}, nil
		}
	} else {
		files, err = fetchReflectionFiles(ctx, conn)
		if err != nil {
			st := status.Convert(err)
			return &domain.GrpcInvokeResponse{
				GrpcCode:   int(st.Code()),
				StatusText: st.Code().String(),
				Error:      err.Error(),
				Body:       fmt.Sprintf(`{"error": %q}`, err.Error()),
				Headers:    map[string]string{},
				Trailers:   map[string]string{},
				TimeMs:     time.Since(startTime).Milliseconds(),
			}, nil
		}
	}

	md, err := findMethodDescriptor(files, req.FullMethod, req.Service, req.Method)
	if err != nil {
		return &domain.GrpcInvokeResponse{
			GrpcCode:   int(codes.NotFound),
			StatusText: codes.NotFound.String(),
			Error:      err.Error(),
			Body:       fmt.Sprintf(`{"error": %q}`, err.Error()),
			Headers:    map[string]string{},
			Trailers:   map[string]string{},
			TimeMs:     time.Since(startTime).Milliseconds(),
		}, nil
	}

	inMsg := dynamicpb.NewMessage(md.Input())
	bodyText := strings.TrimSpace(req.Body)
	if bodyText == "" {
		bodyText = "{}"
	}
	unmarshalOpts := protojson.UnmarshalOptions{DiscardUnknown: true}
	if err := unmarshalOpts.Unmarshal([]byte(bodyText), inMsg); err != nil {
		return &domain.GrpcInvokeResponse{
			GrpcCode:   int(codes.InvalidArgument),
			StatusText: codes.InvalidArgument.String(),
			Error:      fmt.Sprintf("invalid JSON request payload: %v", err),
			Body:       fmt.Sprintf(`{"error": %q}`, err.Error()),
			Headers:    map[string]string{},
			Trailers:   map[string]string{},
			TimeMs:     time.Since(startTime).Milliseconds(),
		}, nil
	}

	fullMethod := formatFullMethod(md)
	marshalOpts := protojson.MarshalOptions{
		Multiline:       true,
		Indent:          "  ",
		EmitUnpopulated: true,
	}

	var respHeaders, respTrailers metadata.MD

	if md.IsStreamingServer() && !md.IsStreamingClient() {
		streamDesc := &grpc.StreamDesc{
			StreamName:    string(md.Name()),
			ServerStreams: true,
		}
		stream, err := conn.NewStream(ctx, streamDesc, fullMethod, grpc.Header(&respHeaders), grpc.Trailer(&respTrailers))
		if err != nil {
			return errorInvokeResponse(err, respHeaders, respTrailers, startTime), nil
		}
		if err := stream.SendMsg(inMsg); err != nil {
			return errorInvokeResponse(err, respHeaders, respTrailers, startTime), nil
		}
		if err := stream.CloseSend(); err != nil {
			return errorInvokeResponse(err, respHeaders, respTrailers, startTime), nil
		}

		var chunks []string
		for {
			outMsg := dynamicpb.NewMessage(md.Output())
			err := stream.RecvMsg(outMsg)
			if errors.Is(err, io.EOF) {
				break
			}
			if err != nil {
				return errorInvokeResponse(err, respHeaders, respTrailers, startTime), nil
			}
			jsonBytes, _ := marshalOpts.Marshal(outMsg)
			chunkStr := string(jsonBytes)
			chunks = append(chunks, chunkStr)
			if req.RequestID != "" {
				c.emitEvent("grpc:stream:message:"+req.RequestID, map[string]any{
					"request_id": req.RequestID,
					"data":       chunkStr,
					"timestamp":  time.Now().Format("15:04:05.000"),
				})
			}
		}
		joined := "[\n" + strings.Join(chunks, ",\n") + "\n]"
		if len(chunks) == 0 {
			joined = "[]"
		}
		return &domain.GrpcInvokeResponse{
			GrpcCode:   int(codes.OK),
			StatusText: codes.OK.String(),
			Body:       joined,
			Headers:    mdToMap(respHeaders),
			Trailers:   mdToMap(respTrailers),
			TimeMs:     time.Since(startTime).Milliseconds(),
			SizeBytes:  int64(len(joined)),
		}, nil
	}

	outMsg := dynamicpb.NewMessage(md.Output())
	err = conn.Invoke(ctx, fullMethod, inMsg, outMsg, grpc.Header(&respHeaders), grpc.Trailer(&respTrailers))
	if err != nil {
		return errorInvokeResponse(err, respHeaders, respTrailers, startTime), nil
	}

	outBytes, err := marshalOpts.Marshal(outMsg)
	if err != nil {
		return &domain.GrpcInvokeResponse{
			GrpcCode:   int(codes.Internal),
			StatusText: codes.Internal.String(),
			Error:      err.Error(),
			Body:       fmt.Sprintf(`{"error": %q}`, err.Error()),
			Headers:    mdToMap(respHeaders),
			Trailers:   mdToMap(respTrailers),
			TimeMs:     time.Since(startTime).Milliseconds(),
		}, nil
	}

	return &domain.GrpcInvokeResponse{
		GrpcCode:   int(codes.OK),
		StatusText: codes.OK.String(),
		Body:       string(outBytes),
		Headers:    mdToMap(respHeaders),
		Trailers:   mdToMap(respTrailers),
		TimeMs:     time.Since(startTime).Milliseconds(),
		SizeBytes:  int64(len(outBytes)),
	}, nil
}

func errorInvokeResponse(err error, headers, trailers metadata.MD, startTime time.Time) *domain.GrpcInvokeResponse {
	st := status.Convert(err)
	return &domain.GrpcInvokeResponse{
		GrpcCode:   int(st.Code()),
		StatusText: st.Code().String(),
		Error:      st.Message(),
		Body:       fmt.Sprintf(`{"error": %q, "code": %q}`, st.Message(), st.Code().String()),
		Headers:    mdToMap(headers),
		Trailers:   mdToMap(trailers),
		TimeMs:     time.Since(startTime).Milliseconds(),
	}
}

func mdToMap(md metadata.MD) map[string]string {
	out := make(map[string]string, len(md))
	for k, vals := range md {
		out[k] = strings.Join(vals, ", ")
	}
	return out
}

func formatFullMethod(md protoreflect.MethodDescriptor) string {
	svc := md.Parent().(protoreflect.ServiceDescriptor)
	return fmt.Sprintf("/%s/%s", svc.FullName(), md.Name())
}

func findMethodDescriptor(files *protoregistry.Files, fullMethod, serviceName, methodName string) (protoreflect.MethodDescriptor, error) {
	clean := strings.TrimPrefix(strings.TrimSpace(fullMethod), "/")
	if clean != "" {
		parts := strings.Split(clean, "/")
		if len(parts) == 2 {
			serviceName = parts[0]
			methodName = parts[1]
		}
	}

	var found protoreflect.MethodDescriptor
	files.RangeFiles(func(fd protoreflect.FileDescriptor) bool {
		svcs := fd.Services()
		for i := 0; i < svcs.Len(); i++ {
			svc := svcs.Get(i)
			if serviceName != "" && string(svc.FullName()) != serviceName && string(svc.Name()) != serviceName {
				continue
			}
			methods := svc.Methods()
			for j := 0; j < methods.Len(); j++ {
				m := methods.Get(j)
				if string(m.Name()) == methodName {
					found = m
					return false
				}
			}
		}
		return true
	})

	if found == nil {
		return nil, fmt.Errorf("method %s/%s not found in proto descriptors", serviceName, methodName)
	}
	return found, nil
}

func filesToReflectResponse(files *protoregistry.Files) *domain.GrpcReflectResponse {
	res := &domain.GrpcReflectResponse{Services: []domain.GrpcServiceInfo{}}
	files.RangeFiles(func(fd protoreflect.FileDescriptor) bool {
		svcs := fd.Services()
		for i := 0; i < svcs.Len(); i++ {
			svc := svcs.Get(i)
			svcName := string(svc.FullName())
			if strings.HasPrefix(svcName, "grpc.reflection.") {
				continue
			}
			info := domain.GrpcServiceInfo{
				Name:    svcName,
				Methods: make([]domain.GrpcMethodInfo, 0, svc.Methods().Len()),
			}
			for j := 0; j < svc.Methods().Len(); j++ {
				m := svc.Methods().Get(j)
				sample := buildSampleJSON(m.Input())
				info.Methods = append(info.Methods, domain.GrpcMethodInfo{
					Name:            string(m.Name()),
					FullMethod:      fmt.Sprintf("/%s/%s", svcName, m.Name()),
					InputType:       string(m.Input().FullName()),
					OutputType:      string(m.Output().FullName()),
					ClientStreaming: m.IsStreamingClient(),
					ServerStreaming: m.IsStreamingServer(),
					SampleInput:     sample,
				})
			}
			res.Services = append(res.Services, info)
		}
		return true
	})
	return res
}

func buildSampleJSON(md protoreflect.MessageDescriptor) string {
	msg := dynamicpb.NewMessage(md)
	opts := protojson.MarshalOptions{
		Multiline:       true,
		Indent:          "  ",
		EmitUnpopulated: true,
	}
	b, err := opts.Marshal(msg)
	if err != nil {
		return "{}"
	}
	return string(b)
}

func fetchReflectionFiles(ctx context.Context, conn *grpc.ClientConn) (*protoregistry.Files, error) {
	fdps, err := fetchReflectionV1(ctx, conn)
	if err != nil {
		st := status.Convert(err)
		if st.Code() == codes.Unimplemented {
			fdps, err = fetchReflectionV1Alpha(ctx, conn)
		}
	}
	if err != nil {
		return nil, fmt.Errorf("server reflection failed: %w", err)
	}

	fds := &descriptorpb.FileDescriptorSet{File: fdps}
	return protodesc.NewFiles(fds)
}

func fetchReflectionV1(ctx context.Context, conn *grpc.ClientConn) ([]*descriptorpb.FileDescriptorProto, error) {
	client := rpbv1.NewServerReflectionClient(conn)
	stream, err := client.ServerReflectionInfo(ctx)
	if err != nil {
		return nil, err
	}
	defer stream.CloseSend()

	if err := stream.Send(&rpbv1.ServerReflectionRequest{
		MessageRequest: &rpbv1.ServerReflectionRequest_ListServices{ListServices: ""},
	}); err != nil {
		return nil, err
	}
	resp, err := stream.Recv()
	if err != nil {
		return nil, err
	}
	if errResp := resp.GetErrorResponse(); errResp != nil {
		return nil, status.Error(codes.Code(errResp.ErrorCode), errResp.ErrorMessage)
	}

	listResp := resp.GetListServicesResponse()
	if listResp == nil {
		return nil, errors.New("empty list services response")
	}

	seen := map[string]bool{}
	var all []*descriptorpb.FileDescriptorProto

	var resolveBySymbol func(sym string) error
	var resolveByFile func(filename string) error

	addFileBytes := func(rawFiles [][]byte) error {
		for _, raw := range rawFiles {
			var fdp descriptorpb.FileDescriptorProto
			if err := proto.Unmarshal(raw, &fdp); err != nil {
				return err
			}
			name := fdp.GetName()
			if seen[name] {
				continue
			}
			seen[name] = true
			for _, dep := range fdp.GetDependency() {
				if !seen[dep] {
					if err := resolveByFile(dep); err != nil {
						return err
					}
				}
			}
			all = append(all, &fdp)
		}
		return nil
	}

	resolveByFile = func(filename string) error {
		if seen[filename] {
			return nil
		}
		if err := stream.Send(&rpbv1.ServerReflectionRequest{
			MessageRequest: &rpbv1.ServerReflectionRequest_FileByFilename{FileByFilename: filename},
		}); err != nil {
			return err
		}
		r, err := stream.Recv()
		if err != nil {
			return err
		}
		if fdr := r.GetFileDescriptorResponse(); fdr != nil {
			return addFileBytes(fdr.FileDescriptorProto)
		}
		return nil
	}

	resolveBySymbol = func(sym string) error {
		if err := stream.Send(&rpbv1.ServerReflectionRequest{
			MessageRequest: &rpbv1.ServerReflectionRequest_FileContainingSymbol{FileContainingSymbol: sym},
		}); err != nil {
			return err
		}
		r, err := stream.Recv()
		if err != nil {
			return err
		}
		if fdr := r.GetFileDescriptorResponse(); fdr != nil {
			return addFileBytes(fdr.FileDescriptorProto)
		}
		return nil
	}

	for _, svc := range listResp.Service {
		if err := resolveBySymbol(svc.Name); err != nil {
			return nil, err
		}
	}
	return all, nil
}

func fetchReflectionV1Alpha(ctx context.Context, conn *grpc.ClientConn) ([]*descriptorpb.FileDescriptorProto, error) {
	client := rpbv1alpha.NewServerReflectionClient(conn)
	stream, err := client.ServerReflectionInfo(ctx)
	if err != nil {
		return nil, err
	}
	defer stream.CloseSend()

	if err := stream.Send(&rpbv1alpha.ServerReflectionRequest{
		MessageRequest: &rpbv1alpha.ServerReflectionRequest_ListServices{ListServices: ""},
	}); err != nil {
		return nil, err
	}
	resp, err := stream.Recv()
	if err != nil {
		return nil, err
	}
	if errResp := resp.GetErrorResponse(); errResp != nil {
		return nil, status.Error(codes.Code(errResp.ErrorCode), errResp.ErrorMessage)
	}

	listResp := resp.GetListServicesResponse()
	if listResp == nil {
		return nil, errors.New("empty list services response")
	}

	seen := map[string]bool{}
	var all []*descriptorpb.FileDescriptorProto

	var resolveByFile func(filename string) error
	addFileBytes := func(rawFiles [][]byte) error {
		for _, raw := range rawFiles {
			var fdp descriptorpb.FileDescriptorProto
			if err := proto.Unmarshal(raw, &fdp); err != nil {
				return err
			}
			name := fdp.GetName()
			if seen[name] {
				continue
			}
			seen[name] = true
			for _, dep := range fdp.GetDependency() {
				if !seen[dep] {
					if err := resolveByFile(dep); err != nil {
						return err
					}
				}
			}
			all = append(all, &fdp)
		}
		return nil
	}

	resolveByFile = func(filename string) error {
		if seen[filename] {
			return nil
		}
		if err := stream.Send(&rpbv1alpha.ServerReflectionRequest{
			MessageRequest: &rpbv1alpha.ServerReflectionRequest_FileByFilename{FileByFilename: filename},
		}); err != nil {
			return err
		}
		r, err := stream.Recv()
		if err != nil {
			return err
		}
		if fdr := r.GetFileDescriptorResponse(); fdr != nil {
			return addFileBytes(fdr.FileDescriptorProto)
		}
		return nil
	}

	for _, svc := range listResp.Service {
		if err := stream.Send(&rpbv1alpha.ServerReflectionRequest{
			MessageRequest: &rpbv1alpha.ServerReflectionRequest_FileContainingSymbol{FileContainingSymbol: svc.Name},
		}); err != nil {
			return nil, err
		}
		r, err := stream.Recv()
		if err != nil {
			return nil, err
		}
		if fdr := r.GetFileDescriptorResponse(); fdr != nil {
			if err := addFileBytes(fdr.FileDescriptorProto); err != nil {
				return nil, err
			}
		}
	}
	return all, nil
}
