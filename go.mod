module github.com/kodahq-cloud/api

go 1.26.0

require (
	github.com/coder/websocket v1.8.17
	github.com/getsentry/sentry-go v0.50.1
	github.com/golang-migrate/migrate/v4 v4.20.1
	github.com/google/uuid v1.6.0
	github.com/google/wire v0.7.0
	github.com/kodahq-cloud/core v0.0.1
	github.com/kodahq-cloud/proto v0.0.8
	github.com/rs/zerolog v1.35.1
	github.com/spf13/viper v1.21.0
	github.com/wailsapp/wails/v3 v3.2.0
	github.com/zalando/go-keyring v0.2.9
	google.golang.org/grpc v1.86.0
	google.golang.org/protobuf v1.36.12
	modernc.org/sqlite v1.64.0
)

require (
	github.com/danieljoos/wincred v1.2.3 // indirect
	github.com/dustin/go-humanize v1.1.0 // indirect
	github.com/ebitengine/purego v0.11.3 // indirect
	github.com/fsnotify/fsnotify v1.10.1 // indirect
	github.com/go-ole/go-ole v1.3.0 // indirect
	github.com/go-viper/mapstructure/v2 v2.6.0 // indirect
	github.com/godbus/dbus/v5 v5.2.4 // indirect
	github.com/lib/pq v1.12.3 // indirect
	github.com/mattn/go-colorable v0.1.16 // indirect
	github.com/mattn/go-isatty v0.0.24 // indirect
	github.com/mattn/go-sqlite3 v1.14.55 // indirect
	github.com/ncruces/go-strftime v1.2.2 // indirect
	github.com/pelletier/go-toml/v2 v2.4.3 // indirect
	github.com/remyoudompheng/bigfft v0.0.0-20230129092748-24d4a6f8daec // indirect
	github.com/sagikazarmark/locafero v0.12.0 // indirect
	github.com/spf13/afero v1.16.1 // indirect
	github.com/spf13/cast v1.11.0 // indirect
	github.com/spf13/pflag v1.1.0 // indirect
	github.com/stretchr/testify v1.12.1 // indirect
	github.com/subosito/gotenv v1.6.0 // indirect
	go.yaml.in/yaml/v3 v3.0.6 // indirect
	golang.org/x/net v0.65.0 // indirect
	golang.org/x/sys v0.51.0 // indirect
	golang.org/x/term v0.49.0 // indirect
	golang.org/x/text v0.45.0 // indirect
	google.golang.org/genproto/googleapis/rpc v0.0.0-20261221170044-6871568f69e5 // indirect
	modernc.org/libc v1.83.4 // indirect
	modernc.org/mathutil v1.7.1 // indirect
	modernc.org/memory v1.13.2 // indirect
)

// replace github.com/wailsapp/wails/v3 v3.0.0 => /home/tss/project/pkg/mod

ignore (
	frontend/dist
	frontend/node_modules
)
