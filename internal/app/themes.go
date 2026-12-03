package app

// User themes live in the config folder, one folder each:
//
//	<config dir>/kino/themes/<name>/theme.kino  a `video { theme: { ... } }` block
//
// A folder without a theme.kino uses its only .kino file, so a theme repo can
// be cloned straight in. The engine parses the scripts (themeTokens in
// src/core/movie.ts); the CLI reads the same folders (src/node/themes.ts).

import (
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// UserTheme is a theme folder's script.
type UserTheme struct {
	Name   string `json:"name"`
	Path   string `json:"path"`
	Source string `json:"source"`
}

// ThemesView is the user themes and the folder they come from.
type ThemesView struct {
	Dir    string      `json:"dir"`
	Themes []UserTheme `json:"themes"`
}

// themesDir can be moved for tests.
var themesDir = func() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	return filepath.Join(dir, "kino", "themes")
}

// Themes lists the user themes, by name.
func (a *App) Themes() ThemesView {
	dir := themesDir()
	view := ThemesView{Dir: dir, Themes: []UserTheme{}}
	if dir == "" {
		return view
	}
	ents, err := os.ReadDir(dir)
	if err != nil {
		return view
	}
	for _, e := range ents {
		if strings.HasPrefix(e.Name(), ".") {
			continue
		}
		script := themeScript(filepath.Join(dir, e.Name()))
		if script == "" {
			continue
		}
		src, err := os.ReadFile(script)
		if err != nil {
			continue
		}
		view.Themes = append(view.Themes, UserTheme{Name: e.Name(), Path: script, Source: string(src)})
	}
	sort.Slice(view.Themes, func(i, j int) bool { return view.Themes[i].Name < view.Themes[j].Name })
	return view
}

// themeScript is a theme folder's theme.kino, or its only .kino file ("" if
// it has neither, or isn't a folder).
func themeScript(dir string) string {
	ents, err := os.ReadDir(dir)
	if err != nil {
		return ""
	}
	var scripts []string
	for _, e := range ents {
		if e.IsDir() || strings.HasPrefix(e.Name(), ".") || filepath.Ext(e.Name()) != ".kino" {
			continue
		}
		if e.Name() == "theme.kino" {
			return filepath.Join(dir, e.Name())
		}
		scripts = append(scripts, e.Name())
	}
	if len(scripts) != 1 {
		return ""
	}
	return filepath.Join(dir, scripts[0])
}
