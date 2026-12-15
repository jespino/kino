package main

// kino export: the studio's Export menu from the command line. The deck is
// opened like in the studio and the same page runs the export in a hidden
// window (frontend/src/headless.ts); its save dialog is answered with the
// output path. So the files are the ones the studio makes, and the installed
// app needs nothing else (no Node, no ffmpeg), only a display to draw on.

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jespino/agentstudio/studio"
	"github.com/jespino/kino/internal/agentctx"
	"github.com/jespino/kino/internal/app"
	"github.com/wailsapp/wails/v3/pkg/application"
)

const exportUsage = `Usage: kino export [flags] <deck.kino | project folder>

Exports a deck like the studio's Export menu does.

Formats (picked by --format, else by the extension of -o, else pdf):
  pdf    the slides, a page per step and sub-step
  html   one self-contained file that presents in any browser
  zip    the same presentation as separate files in a zip: index.html,
         the player, the deck, the fonts and the pictures
  mp4    the whole video, with narration
  svg    one frame (--at)
  png    one frame (--at)

Flags:
  -o, --output FILE   where to write (default: <deck name>.<format> here)
  -f, --format NAME   pdf, html, zip, mp4, svg or png
      --theme NAME    use this theme instead of the deck's
      --at TIME       the frame for svg and png: 3.5s, 1500ms or 3.5 (seconds); default 0
      --scale N       pdf: page size × the video size (default from the settings, 2);
                      png: picture size × the video size (default 1)
      --bitrate N     mp4: Mbit/s (default from the settings, 8)
      --no-voice      mp4: leave the narration out
      --show          show the window while exporting (debugging)

Examples:
  kino export talk.kino                      # talk.pdf
  kino export talk.kino -o out/talk.html
  kino export talk.kino -f zip               # talk.zip
  kino export talk.kino -f mp4 --no-voice
  kino export talk.kino -o cover.png --at 2s --scale 2
`

var exportFormats = []string{"pdf", "html", "zip", "mp4", "svg", "png"}

type exportJob struct {
	deck, out, format, theme string
	at                       float64 // ms
	scale, bitrate           float64 // 0 = default
	noVoice, show            bool
}

func parseExportArgs(args []string) (*exportJob, error) {
	j := &exportJob{}
	fs := flag.NewFlagSet("kino export", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	fs.StringVar(&j.out, "o", "", "")
	fs.StringVar(&j.out, "output", "", "")
	fs.StringVar(&j.format, "f", "", "")
	fs.StringVar(&j.format, "format", "", "")
	fs.StringVar(&j.theme, "theme", "", "")
	at := fs.String("at", "", "")
	fs.Float64Var(&j.scale, "scale", 0, "")
	fs.Float64Var(&j.bitrate, "bitrate", 0, "")
	fs.BoolVar(&j.noVoice, "no-voice", false, "")
	fs.BoolVar(&j.show, "show", false, "")

	// flags may come before or after the deck
	var rest []string
	for {
		if err := fs.Parse(args); err != nil {
			return nil, err
		}
		if fs.NArg() == 0 {
			break
		}
		rest = append(rest, fs.Arg(0))
		args = fs.Args()[1:]
	}
	switch len(rest) {
	case 0:
		return nil, errors.New("which deck? give a .kino file or a project folder")
	case 1:
		j.deck = rest[0]
	default:
		return nil, fmt.Errorf("one deck at a time (got %s)", strings.Join(rest, ", "))
	}

	j.format = strings.ToLower(strings.TrimPrefix(j.format, "."))
	ext := strings.ToLower(strings.TrimPrefix(filepath.Ext(j.out), "."))
	if ext == "htm" {
		ext = "html"
	}
	switch {
	case j.format == "" && ext == "":
		j.format = "pdf"
	case j.format == "":
		j.format = ext
		if !knownFormat(ext) {
			return nil, fmt.Errorf("can't tell the format from %s: use --format (%s)", j.out, strings.Join(exportFormats, ", "))
		}
	case !knownFormat(j.format):
		return nil, fmt.Errorf("unknown format %q (%s)", j.format, strings.Join(exportFormats, ", "))
	case ext != "" && ext != j.format:
		return nil, fmt.Errorf("%s is not a .%s file", j.out, j.format)
	}
	if j.out == "" {
		stem := strings.TrimSuffix(filepath.Base(j.deck), filepath.Ext(j.deck))
		if st, err := os.Stat(j.deck); err == nil && st.IsDir() {
			abs, _ := filepath.Abs(j.deck)
			stem = filepath.Base(abs)
		}
		j.out = stem + "." + j.format
	} else if ext == "" {
		j.out += "." + j.format
	}

	if *at != "" {
		ms, err := parseTime(*at)
		if err != nil {
			return nil, fmt.Errorf("--at: %w", err)
		}
		j.at = ms
	}
	if j.scale < 0 || j.bitrate < 0 {
		return nil, errors.New("--scale and --bitrate must be positive")
	}
	return j, nil
}

func knownFormat(f string) bool { return slices.Contains(exportFormats, f) }

// parseTime reads 3.5s, 1500ms or 3.5 (seconds) as milliseconds.
func parseTime(s string) (float64, error) {
	unit := 1000.0
	switch {
	case strings.HasSuffix(s, "ms"):
		s, unit = strings.TrimSuffix(s, "ms"), 1
	case strings.HasSuffix(s, "s"):
		s = strings.TrimSuffix(s, "s")
	}
	v, err := strconv.ParseFloat(s, 64)
	if err != nil || v < 0 {
		return 0, fmt.Errorf("not a time: %q (try 3.5s or 1500ms)", s)
	}
	return v * unit, nil
}

// The page's query string: the job for headless.ts.
func (j *exportJob) query() string {
	q := url.Values{"format": {j.format}}
	if j.theme != "" {
		q.Set("theme", j.theme)
	}
	if j.at > 0 {
		q.Set("at", strconv.FormatFloat(j.at, 'f', -1, 64))
	}
	if j.scale > 0 {
		q.Set("scale", strconv.FormatFloat(j.scale, 'f', -1, 64))
	}
	if j.bitrate > 0 {
		q.Set("bitrate", strconv.FormatFloat(j.bitrate, 'f', -1, 64))
	}
	if j.noVoice {
		q.Set("voice", "0")
	}
	return q.Encode()
}

// exportDialogs answers the save dialog with the output path.
type exportDialogs struct{ out string }

func (d exportDialogs) SaveFile(title, start, name string) (string, error) { return d.out, nil }
func (exportDialogs) ChooseDirectory(string, string, bool) (string, error) {
	return "", errors.New("no dialogs in kino export")
}
func (exportDialogs) ChooseFiles(string, string, []studio.Filter) ([]string, error) {
	return nil, errors.New("no dialogs in kino export")
}

// exportResult is what the page posts to /__kino/cli/done.
type exportResult struct {
	OK    bool   `json:"ok"`
	Path  string `json:"path"`
	Note  string `json:"note"`
	Error string `json:"error"`
}

// idleLimit ends an export that stopped reporting (a page that never loaded).
// Narration clips and video frames report as they go.
const idleLimit = 5 * time.Minute

// runExport runs `kino export` and returns the exit code.
func runExport(args []string, assets fs.FS, docs agentctx.Docs) int {
	fail := func(err error) int {
		fmt.Fprintf(os.Stderr, "kino export: %v\n", err)
		return 1
	}
	for _, a := range args {
		if a == "-h" || a == "--help" || a == "-help" {
			fmt.Print(exportUsage)
			return 0
		}
	}
	j, err := parseExportArgs(args)
	if err != nil {
		fmt.Fprintf(os.Stderr, "kino export: %v\n\n%s", err, exportUsage)
		return 2
	}
	if runtime.GOOS == "linux" && os.Getenv("DISPLAY") == "" && os.Getenv("WAYLAND_DISPLAY") == "" {
		return fail(errors.New("needs a display: it draws in a hidden window (on a server, run it under xvfb-run)"))
	}
	if j.out, err = filepath.Abs(j.out); err != nil {
		return fail(err)
	}
	if err := os.MkdirAll(filepath.Dir(j.out), 0o755); err != nil {
		return fail(err)
	}

	// keep this deck off the studio's recent list
	tmp, err := os.MkdirTemp("", "kino-export-")
	if err != nil {
		return fail(err)
	}
	defer os.RemoveAll(tmp)
	app.UseRecentFile(filepath.Join(tmp, "recent.json"))

	svc := app.New(nil, docs)
	if _, err := svc.OpenProject(j.deck); err != nil {
		return fail(err)
	}
	svc.SetDialogs(exportDialogs{out: j.out})

	var (
		mu     sync.Mutex
		result *exportResult
		last   = time.Now()
	)
	wa := application.New(application.Options{
		Name:     "Kino export",
		LogLevel: slog.LevelError,
		Services: []application.Service{application.NewService(svc)},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
			Middleware: func(next http.Handler) http.Handler {
				return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					p := r.URL.Path
					switch {
					case p == "/__kino/cli/progress":
						b, _ := io.ReadAll(io.LimitReader(r.Body, 4096))
						mu.Lock()
						last = time.Now()
						mu.Unlock()
						fmt.Fprintf(os.Stderr, "%s\n", b)
					case p == "/__kino/cli/done":
						var res exportResult
						if err := json.NewDecoder(r.Body).Decode(&res); err != nil {
							res = exportResult{Error: "bad report from the page: " + err.Error()}
						}
						mu.Lock()
						if result == nil {
							result = &res
						}
						mu.Unlock()
						go application.Get().Quit()
					case strings.HasPrefix(p, studio.StudioRoute):
						svc.StudioHTTP().ServeHTTP(w, r)
					case strings.HasPrefix(p, "/__kino/"):
						svc.ServeHTTP(w, r)
					default:
						next.ServeHTTP(w, r)
					}
				})
			},
		},
		OnShutdown: svc.Shutdown,
		Mac: application.MacOptions{
			ActivationPolicy: application.ActivationPolicyAccessory,
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
	})
	svc.SetEmitter(func(name string, data any) { wa.Event.Emit(name, data) })

	// the page draws at the video's size whatever the window's
	wa.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:  "Kino export",
		Width:  1280,
		Height: 720,
		Hidden: !j.show,
		URL:    "/?" + j.query() + "#export",
	})

	// give up on a page that went quiet
	go func() {
		for range time.Tick(5 * time.Second) {
			mu.Lock()
			idle, done := time.Since(last), result != nil
			if !done && idle > idleLimit {
				result = &exportResult{Error: fmt.Sprintf("the export stopped responding (nothing for %s)", idleLimit)}
				done = true
				mu.Unlock()
				wa.Quit()
				return
			}
			mu.Unlock()
			if done {
				return
			}
		}
	}()

	if err := wa.Run(); err != nil {
		return fail(err)
	}
	mu.Lock()
	defer mu.Unlock()
	switch {
	case result == nil:
		return fail(errors.New("the window closed before the export finished"))
	case !result.OK:
		return fail(errors.New(result.Error))
	}
	msg := "wrote " + result.Path
	if result.Note != "" {
		msg += ", " + result.Note
	}
	fmt.Fprintln(os.Stderr, msg)
	return 0
}
