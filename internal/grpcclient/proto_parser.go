package grpcclient

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"google.golang.org/protobuf/reflect/protodesc"
	"google.golang.org/protobuf/reflect/protoregistry"
	"google.golang.org/protobuf/types/descriptorpb"
)

var scalarTypes = map[string]descriptorpb.FieldDescriptorProto_Type{
	"double":   descriptorpb.FieldDescriptorProto_TYPE_DOUBLE,
	"float":    descriptorpb.FieldDescriptorProto_TYPE_FLOAT,
	"int64":    descriptorpb.FieldDescriptorProto_TYPE_INT64,
	"uint64":   descriptorpb.FieldDescriptorProto_TYPE_UINT64,
	"int32":    descriptorpb.FieldDescriptorProto_TYPE_INT32,
	"fixed64":  descriptorpb.FieldDescriptorProto_TYPE_FIXED64,
	"fixed32":  descriptorpb.FieldDescriptorProto_TYPE_FIXED32,
	"bool":     descriptorpb.FieldDescriptorProto_TYPE_BOOL,
	"string":   descriptorpb.FieldDescriptorProto_TYPE_STRING,
	"bytes":    descriptorpb.FieldDescriptorProto_TYPE_BYTES,
	"uint32":   descriptorpb.FieldDescriptorProto_TYPE_UINT32,
	"sfixed32": descriptorpb.FieldDescriptorProto_TYPE_SFIXED32,
	"sfixed64": descriptorpb.FieldDescriptorProto_TYPE_SFIXED64,
	"sint32":   descriptorpb.FieldDescriptorProto_TYPE_SINT32,
	"sint64":   descriptorpb.FieldDescriptorProto_TYPE_SINT64,
}

var (
	reLineComment  = regexp.MustCompile(`//.*`)
	reBlockComment = regexp.MustCompile(`(?s)/\*.*?\*/`)
	rePackage      = regexp.MustCompile(`^package\s+([a-zA-Z0-9_.]+)\s*;`)
	reRPC          = regexp.MustCompile(`^rpc\s+([a-zA-Z0-9_]+)\s*\(\s*(stream\s+)?([a-zA-Z0-9_.]+)\s*\)\s+returns\s*\(\s*(stream\s+)?([a-zA-Z0-9_.]+)\s*\)`)
	reField        = regexp.MustCompile(`^(repeated\s+|optional\s+|required\s+)?([a-zA-Z0-9_.]+)\s+([a-zA-Z0-9_]+)\s*=\s*(\d+)`)
	reMapField     = regexp.MustCompile(`^map\s*<\s*([a-zA-Z0-9_]+)\s*,\s*([a-zA-Z0-9_.]+)\s*>\s+([a-zA-Z0-9_]+)\s*=\s*(\d+)`)
	reEnumValue    = regexp.MustCompile(`^([a-zA-Z0-9_]+)\s*=\s*(-?\d+)`)
)

// ParseProtoFiles parses a .proto source string into a protoregistry.Files registry.
func ParseProtoFiles(protoContent string) (*protoregistry.Files, error) {
	cleaned := reBlockComment.ReplaceAllString(protoContent, "")
	lines := strings.Split(cleaned, "\n")

	syntax := "proto3"
	pkg := ""

	fdp := &descriptorpb.FileDescriptorProto{
		Name:   strPtr("uploaded.proto"),
		Syntax: &syntax,
	}

	type blockKind int
	const (
		blockTop blockKind = iota
		blockMessage
		blockEnum
		blockService
	)
	type stackFrame struct {
		kind blockKind
		msg  *descriptorpb.DescriptorProto
		enum *descriptorpb.EnumDescriptorProto
		svc  *descriptorpb.ServiceDescriptorProto
	}

	stack := []stackFrame{{kind: blockTop}}

	for _, rawLine := range lines {
		line := strings.TrimSpace(reLineComment.ReplaceAllString(rawLine, ""))
		if line == "" {
			continue
		}

		// Handle closing brace on its own or after statement
		if line == "}" || line == "};" {
			if len(stack) > 1 {
				stack = stack[:len(stack)-1]
			}
			continue
		}

		cur := &stack[len(stack)-1]

		if cur.kind == blockTop {
			if strings.HasPrefix(line, "syntax") {
				if strings.Contains(line, `"proto2"`) {
					syntax = "proto2"
				}
				continue
			}
			if m := rePackage.FindStringSubmatch(line); len(m) == 2 {
				pkg = m[1]
				fdp.Package = &pkg
				continue
			}
		}

		if strings.HasPrefix(line, "service ") && strings.Contains(line, "{") {
			name := strings.TrimSpace(strings.TrimSuffix(strings.TrimPrefix(line, "service "), "{"))
			name = strings.Fields(name)[0]
			svc := &descriptorpb.ServiceDescriptorProto{Name: strPtr(name)}
			fdp.Service = append(fdp.Service, svc)
			if !strings.Contains(line, "}") {
				stack = append(stack, stackFrame{kind: blockService, svc: svc})
			}
			continue
		}

		if strings.HasPrefix(line, "message ") && strings.Contains(line, "{") {
			name := strings.TrimSpace(strings.TrimSuffix(strings.TrimPrefix(line, "message "), "{"))
			name = strings.Fields(name)[0]
			msg := &descriptorpb.DescriptorProto{Name: strPtr(name)}
			if cur.kind == blockMessage && cur.msg != nil {
				cur.msg.NestedType = append(cur.msg.NestedType, msg)
			} else {
				fdp.MessageType = append(fdp.MessageType, msg)
			}
			if !strings.Contains(line, "}") {
				stack = append(stack, stackFrame{kind: blockMessage, msg: msg})
			}
			continue
		}

		if strings.HasPrefix(line, "enum ") && strings.Contains(line, "{") {
			name := strings.TrimSpace(strings.TrimSuffix(strings.TrimPrefix(line, "enum "), "{"))
			name = strings.Fields(name)[0]
			en := &descriptorpb.EnumDescriptorProto{Name: strPtr(name)}
			if cur.kind == blockMessage && cur.msg != nil {
				cur.msg.EnumType = append(cur.msg.EnumType, en)
			} else {
				fdp.EnumType = append(fdp.EnumType, en)
			}
			if !strings.Contains(line, "}") {
				stack = append(stack, stackFrame{kind: blockEnum, enum: en})
			}
			continue
		}

		if cur.kind == blockService && cur.svc != nil {
			if m := reRPC.FindStringSubmatch(line); len(m) == 6 {
				cStream := strings.TrimSpace(m[2]) == "stream"
				sStream := strings.TrimSpace(m[4]) == "stream"
				inType := qualifyType(pkg, m[3])
				outType := qualifyType(pkg, m[5])
				method := &descriptorpb.MethodDescriptorProto{
					Name:            strPtr(m[1]),
					InputType:       strPtr(inType),
					OutputType:      strPtr(outType),
					ClientStreaming: &cStream,
					ServerStreaming: &sStream,
				}
				cur.svc.Method = append(cur.svc.Method, method)
			}
			continue
		}

		if cur.kind == blockEnum && cur.enum != nil {
			if m := reEnumValue.FindStringSubmatch(line); len(m) == 3 {
				num, _ := strconv.Atoi(m[2])
				num32 := int32(num)
				cur.enum.Value = append(cur.enum.Value, &descriptorpb.EnumValueDescriptorProto{
					Name:   strPtr(m[1]),
					Number: &num32,
				})
			}
			continue
		}

		if cur.kind == blockMessage && cur.msg != nil {
			if m := reMapField.FindStringSubmatch(line); len(m) == 5 {
				num, _ := strconv.Atoi(m[4])
				num32 := int32(num)
				entryName := capitalize(m[3]) + "Entry"
				mapEntry := true
				keyField := buildField("key", 1, descriptorpb.FieldDescriptorProto_LABEL_OPTIONAL, m[1], pkg)
				valField := buildField("value", 2, descriptorpb.FieldDescriptorProto_LABEL_OPTIONAL, m[2], pkg)
				cur.msg.NestedType = append(cur.msg.NestedType, &descriptorpb.DescriptorProto{
					Name:    strPtr(entryName),
					Field:   []*descriptorpb.FieldDescriptorProto{keyField, valField},
					Options: &descriptorpb.MessageOptions{MapEntry: &mapEntry},
				})
				label := descriptorpb.FieldDescriptorProto_LABEL_REPEATED
				typ := descriptorpb.FieldDescriptorProto_TYPE_MESSAGE
				typeName := entryName
				cur.msg.Field = append(cur.msg.Field, &descriptorpb.FieldDescriptorProto{
					Name:     strPtr(m[3]),
					Number:   &num32,
					Label:    &label,
					Type:     &typ,
					TypeName: &typeName,
				})
				continue
			}

			if m := reField.FindStringSubmatch(line); len(m) == 5 {
				num, _ := strconv.Atoi(m[4])
				label := descriptorpb.FieldDescriptorProto_LABEL_OPTIONAL
				if strings.TrimSpace(m[1]) == "repeated" {
					label = descriptorpb.FieldDescriptorProto_LABEL_REPEATED
				} else if strings.TrimSpace(m[1]) == "required" {
					label = descriptorpb.FieldDescriptorProto_LABEL_REQUIRED
				}
				cur.msg.Field = append(cur.msg.Field, buildField(m[3], int32(num), label, m[2], pkg))
			}
		}
	}

	if len(fdp.Service) == 0 {
		return nil, fmt.Errorf("no gRPC service definitions found in .proto content")
	}

	files, err := protodesc.NewFiles(&descriptorpb.FileDescriptorSet{
		File: []*descriptorpb.FileDescriptorProto{fdp},
	})
	if err != nil {
		return nil, fmt.Errorf("invalid proto descriptor: %w", err)
	}
	return files, nil
}

func buildField(name string, num int32, label descriptorpb.FieldDescriptorProto_Label, typeStr, pkg string) *descriptorpb.FieldDescriptorProto {
	f := &descriptorpb.FieldDescriptorProto{
		Name:   strPtr(name),
		Number: &num,
		Label:  &label,
	}
	if scalar, ok := scalarTypes[typeStr]; ok {
		f.Type = &scalar
	} else {
		f.TypeName = strPtr(qualifyType(pkg, typeStr))
	}
	return f
}

func qualifyType(pkg, t string) string {
	if strings.HasPrefix(t, ".") {
		return t
	}
	if pkg != "" && !strings.Contains(t, ".") {
		return "." + pkg + "." + t
	}
	return "." + t
}

func capitalize(s string) string {
	if s == "" {
		return s
	}
	return strings.ToUpper(s[:1]) + s[1:]
}

func strPtr(s string) *string { return &s }
