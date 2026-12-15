package main

import (
	"net/url"
	"strings"
	"testing"
)

func TestParseExportArgs(t *testing.T) {
	cases := []struct {
		args           []string
		out, format    string
		query, failure string
	}{
		{args: []string{"talk.kino"}, out: "talk.pdf", format: "pdf", query: "format=pdf"},
		{args: []string{"talk.kino", "-o", "x/slides.html"}, out: "x/slides.html", format: "html", query: "format=html"},
		{args: []string{"talk.kino", "-f", "zip"}, out: "talk.zip", format: "zip", query: "format=zip"},
		{args: []string{"talk.kino", "-o", "deck.zip"}, out: "deck.zip", format: "zip", query: "format=zip"},
		{args: []string{"-f", "mp4", "talk.kino", "--no-voice", "--bitrate", "4"}, out: "talk.mp4", format: "mp4", query: "bitrate=4&format=mp4&voice=0"},
		{args: []string{"talk.kino", "-o", "cover", "--format", "png", "--at", "1500ms", "--scale", "2"}, out: "cover.png", format: "png", query: "at=1500&format=png&scale=2"},
		{args: []string{"talk.kino", "-o", "f.svg", "--at", "3.5s", "--theme", "sketch"}, out: "f.svg", format: "svg", query: "at=3500&format=svg&theme=sketch"},
		{args: []string{"talk.kino", "-o", "f.SVG", "--at", "2"}, out: "f.SVG", format: "svg", query: "at=2000&format=svg"},
		{args: []string{}, failure: "which deck"},
		{args: []string{"a.kino", "b.kino"}, failure: "one deck at a time"},
		{args: []string{"talk.kino", "-o", "x.doc"}, failure: "can't tell the format"},
		{args: []string{"talk.kino", "-f", "gif"}, failure: "unknown format"},
		{args: []string{"talk.kino", "-f", "pdf", "-o", "x.html"}, failure: "not a .pdf file"},
		{args: []string{"talk.kino", "--at", "soon"}, failure: "not a time"},
		{args: []string{"talk.kino", "--nope"}, failure: "not defined"},
	}
	for _, c := range cases {
		j, err := parseExportArgs(c.args)
		if c.failure != "" {
			if err == nil || !strings.Contains(err.Error(), c.failure) {
				t.Errorf("%v: want an error with %q, got %v", c.args, c.failure, err)
			}
			continue
		}
		if err != nil {
			t.Errorf("%v: %v", c.args, err)
			continue
		}
		if j.deck != "talk.kino" || j.out != c.out || j.format != c.format {
			t.Errorf("%v: got deck %q out %q format %q", c.args, j.deck, j.out, j.format)
		}
		want, _ := url.ParseQuery(c.query)
		if got := j.query(); got != want.Encode() {
			t.Errorf("%v: query %q, want %q", c.args, got, want.Encode())
		}
	}
}
