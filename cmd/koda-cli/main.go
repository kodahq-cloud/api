package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"os"
)

func main() {
	colPath := flag.String("c", "", "Path to Koda (.koda.json) or Postman v2.1 collection JSON")
	envPath := flag.String("e", "", "Optional path to environment JSON")
	iterations := flag.Int("n", 1, "Number of iterations")
	delayMs := flag.Int("delay", 0, "Delay between requests in ms")
	timeoutMs := flag.Int("timeout", 30000, "Per-request timeout in ms")
	insecure := flag.Bool("insecure", false, "Skip TLS certificate verification")
	bail := flag.Bool("bail", false, "Stop on first failed request")
	reporter := flag.String("reporter", "console", "Output reporter: console | json | junit")
	reportFile := flag.String("report-file", "", "Optional file path to write report output")
	flag.Parse()

	if *colPath == "" {
		fmt.Fprintln(os.Stderr, "Usage: koda-cli -c <collection.json> [-e env.json] [-n 1] [--reporter console|json|junit] [--report-file out]")
		os.Exit(2)
	}

	summary, err := RunCollectionCLI(CLIRunOptions{
		CollectionPath: *colPath,
		EnvPath:        *envPath,
		Iterations:     *iterations,
		DelayMs:        *delayMs,
		TimeoutMs:      *timeoutMs,
		Insecure:       *insecure,
		Bail:           *bail,
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error: %v\n", err)
		os.Exit(2)
	}

	var reportBytes []byte
	switch *reporter {
	case "json":
		reportBytes, _ = json.MarshalIndent(summary, "", "  ")
		fmt.Println(string(reportBytes))
	case "junit":
		reportBytes, _ = RenderJUnitXML(summary)
		fmt.Println(string(reportBytes))
	default:
		fmt.Printf("Collection: %s\n", summary.CollectionName)
		for _, r := range summary.Results {
			mark := "PASS"
			if !r.Passed {
				mark = "FAIL"
			}
			fmt.Printf("[%s] (iter %d) %s %s -> %d (%dms) %s\n", mark, r.Iteration, r.Method, r.Name, r.Status, r.TimeMs, r.Error)
		}
		fmt.Printf("\nTotal: %d | Passed: %d | Failed: %d | Duration: %dms\n", summary.Total, summary.Passed, summary.Failed, summary.DurationMs)
	}

	if *reportFile != "" && len(reportBytes) > 0 {
		if err := os.WriteFile(*reportFile, reportBytes, 0o644); err != nil {
			fmt.Fprintf(os.Stderr, "Failed to write report file: %v\n", err)
			os.Exit(2)
		}
	}

	if summary.Failed > 0 {
		os.Exit(1)
	}
}
