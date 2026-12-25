# Bench decisions

What was decided about bench, and why. Read this before proposing or
building anything. A later session should reason from it, not argue with it.
A decision changes only when the user changes it; when they do, edit its
entry and date it.

Item numbers (#N) are the feature board's
(https://claude.ai/artifact/MX9FKLDDdDEhGLmwu353EZ). PR numbers say "PR".

Each entry:

```
### <item> <title>
- Q: the question
- A: the answer
- Why: the reason
- Status: done (PR) | queued | needs the user | dropped
```

## How we work

### Building
- Q: When does a proposed feature get built?
- A: Only after the user says "do #N". Brainstorm first, then wait.
- Why: features were built before they were discussed, and some weren't wanted.
- Status: standing rule

### Servers
- Q: Who starts or restarts the bench servers (8766, 8767)?
- A: The user, always, even after a merge. Say when a restart is needed.
- Why: they run the board the user is working in.
- Status: standing rule

### Testing a PR
- Q: How does the user test a PR?
- A: Merge main into the PR branch in its worktree, run the checks, then
  `git checkout --detach <branch>` in the main checkout. Test PRs one at a
  time; the all-features branch is stale.
- Why: the page is served from disk, so the main checkout is what the user sees.
- Status: standing rule

### Checking app.js
- Q: How is app.js checked?
- A: Copy it to a .mjs file and `node --check` the copy.
- Why: a plain `node --check` missed a duplicate top-level name that broke
  the page (PR #85).
- Status: standing rule

### Splitting app.js (#23)
- Q: Should app.js stay one big file?
- A: No: split it into modules (issue #87), after the open PRs are merged or closed.
- Why: one big file hid the PR #85 name clash.
- Status: queued

### — Page errors show a mark
- Q: When the page throws (e.g. an unknown card kind stopped every render, so INSERT could not be entered), how do you find out?
- A: Every uncaught error or rejection, and a script that fails to load, shows a red "⚠ N errors" mark in the top-right corner, in bare mode too. Clicking it lists them, counted. Missing images (favicons) are not errors.
- Why: The user asked on 2026-10-26 after the page silently broke INSERT; an unknown card kind is also drawn as its title rather than thrown on (PR #93).
- Status: done (PR)

## Layout and moving

### Fit and the 0 key
- Q: Keep the Fit button and the 0 key?
- A: Removed.
- Why: the user didn't want them. #26 would bring something like them
  back; ask before doing so.
- Status: done

### Moving a tile with the keyboard
- Q: What happens when a tile moved with Super+Enter reaches the view's edge?
- A: The view follows the tile.
- Why: the tile went out of sight.
- Status: done (PR #85)

### Off-view markers
- Q: Where are the triangles for tiles out of view drawn?
- A: On the frame's edge, kept there when the frame changes size.
- Why: they were drawn in the middle of the board (issue #86).
- Status: done (PR #88)

### #22 Card size
- Q: What happens to cards when you zoom?
- A: They keep their size; long text is trimmed.
- Why: cards grew and shrank in ways the user didn't want.
- Status: done (PR #89)

## Groups and projects

### Groups as folders
- Q: What is a group's folder for?
- A: A group acts as a virtual folder. New terminals and Claude started in
  the group open in its folder. Existing tiles are not moved or changed.
- Why: this brings the `ak` "Claude in a project" menu into bench.
- Status: done

### Claude in a group
- Q: How do you start Claude in a project?
- A: Press `c` or the group's Claude button. The tile closes when Claude exits.
- Why: it replaces `ak` items 1, 6 and 7.
- Status: done

### #14 Project tools
- Q: How do a project's scripts show up?
- A: Picking a script makes a button card; pressing the button runs the script.
- Why: the user wanted a button, not a script that runs the moment you pick it.
- Status: done (PR #76)

### #30 Caption prefix
- Q: How do you tell which project a tile belongs to?
- A: bench puts the group name, or else the folder's last part, in front
  of each caption automatically.
- Why: consistent, with nothing to remember. No instruction to Claude is
  involved.
- Status: built 2026-10-26 (Claude's pick: group name, else folder). Terminal
  and Claude tiles only; desktop windows get none.

### #7 Renaming tiles
- Q: Rename tiles by hand (F2, double-click the title)?
- A: No.
- Why: names are only for the user, and the prefix (#30) covers the need.
- Status: dropped (PR #82 closed, branch rename-tile kept)

### #10 Tidy a group
- Q: Pack a group's windows into a neat layout with one key?
- A: No.
- Why: the user would almost never use it.
- Status: dropped (PR #84 closed, branch tidy-group kept)

## Cards

### #6 Cards sent from outside
- Q: Where does a card sent by a shell, script or Claude land?
- A: Next to the sending terminal (`term`), else in the group whose folder
  holds `cwd`, else in the Inbox. A new card pulses, and so does its edge
  marker, until you have looked at it. The view doesn't move.
- Why: the sender knows where it came from; cards shouldn't pile up somewhere random.
- Status: done (PR #81)

### #31 See a PR's diff from its card
- Q: How does the user see what a PR changes without leaving the board?
- A: A PR card has a Diff button; it opens a diff card beside it (files with
  + and − counts on top, then coloured lines, scrollable like a document),
  from `gh pr diff` via `GET /api/diff`. It refetches only when the PR's head
  commit changes; over 1 MB is cut. Stored as a card with `diff: <PR url>`.
- Why: the user's idea, greenlit 2026-10-26.
- Status: done (PR open)

### Sending a card
- Q: How does Claude send a card?
- A: `curl -s localhost:8766/api/links -d "{\"url\":\"...\",\"title\":\"...\",\"term\":\"$BENCH_TERM\",\"pid\":$$,\"cwd\":\"$PWD\"}"`.
  Cards the page adds itself send `from: 'page'`.
- Why: so the card lands by its terminal (#6), and the page's own cards don't go to the Inbox.
- Status: standing rule

### A card's terminal is found from the sender's process
- Q: Which terminal does a sent card belong to, when the sender's BENCH_TERM may be wrong?
- A: When the sender sends its process id (`pid`), the terminal that process
  runs in wins. `term` is the fallback: no pid, a bad one, or a process that is
  under no live terminal. Added 2026-12-24.
- Why: a sender's BENCH_TERM was seen wrong (cards from terminal 455 said 294).
- Status: built

## Palette and help

### Mode badge (#32)
- Q: Where does the mode (NORMAL / INSERT / TILE) show?
- A: In a small fixed badge in the bottom-left corner, above tiles and cards,
  not in the top bar. It shows with the bar collapsed too.
- Why: the user's request (2026-10-26): see the mode at a glance, and keep the
  collapsible bar free of it.
- Status: done

### Command palette
- Q: Which top-bar buttons does the palette replace?
- A: 1:1, Loupe, New terminal, Claude and Architecture are gone. The filter
  box shows only on `/`.
- Why: the palette makes them redundant.
- Status: done (PR #78)

### Help search
- Q: Can you search the `?` dialog?
- A: Yes, with a search box that highlights matches.
- Status: done

## Claude and terminals

### #34 Pointing Claude at a tile
- Q: How do you hand a tile (a note, a terminal, a window) to Claude?
- A: `y` copies a link to `/api/what?ref=wl:<kind>:<id>` for the picked tile.
  Claude asks it and gets what the tile is and how to get at it. A note can
  be read and changed this way, through the server, since it is not a file.
- Why: it works with any Claude, inside bench or not, with nothing to
  remember. The link explains itself where a bare id would not.
- Status: built 2026-10-26

### Claude status
- Q: How do you see what Claude is doing?
- A: A chip and ring on its tile (working, waiting, done), fed by Claude Code
  hooks that run ping_hook.sh.
- Status: done (PR #80)

### Restoring terminals
- Q: What happens to terminals after a reboot or a terminal server restart?
- A: Claude tiles resume their session (`claude --resume <id>`). Other
  terminals come back as placeholders showing the last title, last 3
  commands and old output, with Restore and Close.
- Why: the user wanted to pick up where they left off. This covers page
  terminals only.
- Status: done (PR #79)

## Open

### #10 Tidy a group
- Q: Undo, reading order, drop the ▦ button, group shrink?
- A: Waiting for the user's answers.
- Status: needs the user (PR #84 open)

### #9 Sticky notes
- Q: Merge PR #83?
- A: Merged.
- Status: done (PR #83)

### #9 Where a closed note goes
- Q: Where do closed notes go?
- A: Nowhere: a note is a card in `~/.local/state/winlist/links.json`, its text kept on the card. Closing it sends DELETE /api/links/<id>, and the server drops the card and rewrites the file. No trash, archive or undo; only a backup of links.json brings one back.
- Why: the user asked (2026-10-26) and turned down a "closed notes" bin.
- Status: done

### #29 One session fills the usage log with fake card adds
- Q: How do old loop entries (one page logged 1584 card adds) stop skewing the usage report?
- A: Both: the page logs nothing when `navigator.webdriver` is true or the URL has `?nolog`; usage_report.py drops one page's events of one kind when it logs 300+ in a minute, says how many it ignored, and `--all` shows everything. The poll never counted cards after PR #88 (placed cards are not adds).
- Why: card adds looked like the top action. 300, not 100: fast key repeat reaches ~200 a minute in real use; the loop made 480-620.
- Status: done (PR)

### Note editor looks like the note
- Q: Should typing a note look different from reading it?
- A: No: the editor uses the note's own font (14px system-ui), and it grows with the text so the card is the only thing that scrolls.
- Why: the user saw two scrollbars and the font switch to monospace when editing (2026-10-26).
- Status: replaced 2026-11-23 by "One markdown card, with or without a file"

### Pulses survive a reload and a restart
- Q: Should a pulse (a new card, or Claude finished in a window) stop when the page reloads or the server restarts?
- A: No: new-card pulses are kept in the browser, pings in `~/.local/state/winlist/pings.json`. Both still clear once you have looked at the tile. A ping older than a week is dropped at start.
- Why: the user saw a reload clear the pulse (2026-10-26).
- Status: done (PR)

### #25 The X on a terminal kills a running Claude at once
- Q: What should closing a busy terminal do?
- A: Release + ask: the X closes only on a click that did not move (a press that drags, or a second finger, closes nothing). A terminal running Claude or another program asks on its caption first: a second click or Enter closes, while Esc, a click elsewhere or 4 seconds keep it. An idle shell closes at once. Cards' X also answers only a click.
- Why: a Claude session was lost to a pan or zoom that started on the X (2026-10-29). The X fired on the press.
- Status: done (PR)

### #35 Off-view markers drift into the middle of the screen
- Q: Fix it how?
- A: Snap the frame back: any scroll of #pan is reset to 0,0. The surface is placed by its origin and never scrolled.
- Why: the user saw the triangles inside the view while scrolling a terminal (2026-10-29).
- Status: done (PR)

### Zoom snaps to 1:1 near it
- Q: Terminal text looks blurry at 97%. What should happen?
- A: A zoom that comes to rest within 10% of 100% (90-110%) snaps to exactly 100%, on whole pixels, after 0.3 s, and not while fingers are still pinching. Elsewhere the zoom stays where you left it.
- Why: anywhere but 1:1 every glyph is resampled and the text goes soft (2026-10-29). The user chose this over drawing terminals at a font sized to the zoom.
- Status: done (PR)

### #11 Minimap
- Q: When is the map of the surface shown?
- A: While you pan or zoom, fading 1.2 s after; `m` (or the palette) keeps it shown, remembered across reloads. Bottom-right, 220x150: every tile as a box in its app colour, a pinging one orange, the picked one outlined, filtered-out ones faint, the view as a frame. A press or drag on it carries the view there, and doesn't take the keyboard from the terminal you're typing in.
- Why: zoom is the most used action, mostly zooming out to find something and back (2026-10-29 log review). The user asked to try it; Claude's pick, as no option was chosen.
- Status: done (PR)

### #16 1 toggles: actual size and back
- Q: How should 1 get you back?
- A: A second 1 goes back to the exact zoom and position the first came from, with a short "back to 72%" toast, as long as you haven't panned or zoomed since. Any move of your own (wheel, pinch, drag, the map, a pick that scrolls the view) forgets the way back, and 1 then does 1:1 again. The way back is kept across a reload. Pressing 1 at 100% saves nothing.
- Why: of 118 presses of 1 in Oct 23-29, 115 were followed by a zoom within 5 s (2026-10-29 log review). #38's fly-in should reuse the same slot.
- Status: replaced by "Double Ctrl" below

### #41 The usage log records what you type in a group's folder or name
- Q: The log spelled out text typed into a group's name and folder chips. Fix it how, and what about the lines already logged?
- A: Fix + scrub. The page now counts anything that takes text as typing (contenteditable, open dialogs and menus too), and logs only the keys it acts on by name; any other key is 'other', with no character. `bench/scrub_usage.py` masks the old lines once, keeping a backup beside the log. The report applies the same mask whenever it reads, so anything that slips through is hidden: a run of keys less than 3 s apart that holds a non-page character was typing, and every character in it becomes 'char'.
- Why: the log's promise is "never what is typed"; folder paths were in it (found in the 2026-10-29 log review).
### Text stays sharp at 100%
- Q: Text was still soft at "100%". Why?
- A: The label rounds, so a zoom saved before the snap (e.g. 99.7%) showed as 100% but was still resampled; and tiles and the surface could sit on half pixels (a tile centred on a point lands on x.5). Now a kept zoom near 1:1 snaps at load, the surface and every tile are placed on whole screen pixels, and at exactly 1:1 terminals and text cards are not scaled at all.
- Why: the user saw the blur again after the snap (2026-10-29).
- Status: done (PR)

### #44 A new terminal takes the keyboard
- Q: Should a new terminal (t, c, the palette) be ready to type in, or stay picked in NORMAL until Enter?
- A: Type at once. Once it is listed, the new terminal is focused, as a new terminal window is. If you press a key or click anything while it is starting, it is only picked: you have moved on. Keys typed before its socket opens are held and sent when it does. A terminal a tool button starts runs its own command, so it is only picked.
- Why: usage log, Oct 23-29: of 77 new terminals, the next action was Enter 32 times, a median of 2.3 s later.
- Status: done (PR)

### #23 Split app.js into modules
- Q: Split the 3.2k-line app.js into ES modules, or not?
- A: Not split; a parse check instead. `bench/check_page.sh` parses every page script as the browser will (app.js as a module, index.html's inline scripts), and a GitHub workflow runs it on each PR that touches the page.
- Why: the page shares 39 top-level variables that many sections reassign, and a module cannot assign another's, so a split is a rewrite, not a move: risk with no visible gain. What broke the page in PR #85, a name declared twice, is a parse error in a module, which the check catches.
- Status: done (PR)

### PgUp/PgDn scroll the picked tile in NORMAL
- Q: Scroll a card or terminal without going into it?
- A: Yes. In NORMAL, PgUp/PgDn scroll the picked tile a page: a terminal's (or restored husk's) scrollback, or a document, note or diff card. A Claude terminal (it reads the mouse) gets a page of wheel turns; vim or less gets the key. Desktop windows and link cards: nothing.
- Why: asked by the user 2026-10-30; reading output meant going in and coming out again.
- Status: done (PR)

### #19 Claude chip outlives Claude
- Q: How should a stale Claude chip go away?
- A: Both. For a page terminal the server looks under its shell each poll; with no claude process anywhere below it for 5 s, the chip goes. The whole tree is looked at, not the foreground, because Claude running a tool puts bash or node in front. And ping_hook.sh sends 'gone' on SessionEnd, which clears it at once, X windows included; a crash in an X window still waits for the 30-minute timeout.
- Why: quitting Claude left 'done' or 'waiting' on the tile for good.
- Status: done (PR)

### #18 Reset layout off the top bar
- Q: Where should Reset layout live?
- A: Only in the `:` palette, marked with a ⚠ and an amber highlight. The first Enter (or click) only arms it, and the row says it can't be undone; a second Enter runs it. Typing anything else disarms it.
- Why: the usage log never recorded it in a week, and an always-visible button for something that throws away the whole arrangement is the wrong shape.
- Status: done (PR)

### Ctrl+W in a terminal no longer closes the board unasked
- Q: Ctrl+W (delete a word in bash) closes the whole tab, because Chrome takes it before the page. What to do?
- A: While a terminal has the keyboard, leaving the page asks first (beforeunload: Chrome's "Leave site?"). In NORMAL nothing asks. A reload while typing in a terminal asks too. The terminals themselves always survive in pty_server.
- Why: the likeliest accidental close left after the X fixes (2026-10-30). Skipped for now: undoing a shell exit (Ctrl+D) or a Claude exit.
- Status: done (PR)

### A ⋯ menu instead of the X on every tile
- Q: How to stop accidental closes for good: hold the X, an undo list, or a menu?
- A: A ⋯ on every closable tile (terminals, cards, groups) opens its options. For now: Font (terminals; cycles, menu stays open) and Close. Close turns into "Confirm: close … ✕" in place, and only that closes: three deliberate clicks. Esc or a press elsewhere puts the menu away. It replaces the X, #25's "Close Claude?" question and the font name in the caption. No undo list for now.
- Why: the X kept closing things during pans and zooms (2026-10-29/30). A menu can't be closed through by a stray press, and it gives the caption one place for options.
- Status: done (PR)

### Double Ctrl flips overview ⇄ the picked tile; the 1 key is gone
- Q: The 1 key only works in NORMAL and its way back is fragile. Something better?
- A: Tap Ctrl twice (no other key, click or wheel between, within 350 ms) in any mode, typing in a terminal included: at 100%, or at the picked tile's fitted zoom, it goes to the 30% overview about that tile; anywhere else, and always from the overview, it shows the picked tile whole, centred. Big tiles go below 100%; small ones stop at 100% to keep text sharp (the user asked for this on 2026-12-25; before, it zoomed to 100% about the tile). Nothing picked: 100% ⇄ overview about the middle. 1 and its saved way back are removed; the palette row is "Overview / whole tile".
- Why: resting zooms cluster at 25-35% (28%) and 100%; after 1, the view was zoomed by hand again within 2 min 119 of 173 times (2026-10-30 log review). Ctrl alone sends nothing to a terminal, so it is free in every mode.
- Status: done (PR)

### #39 Cards from a terminal stack in a column beside it
- Q: Cards Claude sends land at the terminal's top right and step down-right over each other and over neighbours. Place them how?
- A: A column on the terminal's right: the first gap from its top down, with nothing overlapping (real rectangles, half a grid apart). If the right side is full (about 8 card heights), under the terminal, then down its left side, then the old step down and right. Cards into a group, the Inbox and new terminals are unchanged. The view doesn't move.
- Why: Oct 23-29, 35 of 109 arrived cards (32%) were dragged within a minute, and cards are the most dragged tile (290 drags). The old check only compared top-left corners.
- Status: done (PR)

### #43 A sharper usage log
- Q: Several findings were guesses because the log couldn't say how a tile was picked or entered, that you panned, or why something closed. Add how much?
- A: All of it. pick {kind, by, n} when the pick changes; activate gains {by, n}; by is click, key, dbl, enter, space, palette, new, back, exit or auto. n is a tile's number for this page load (1, 2, 3…), never a title, URL or id, so re-entering the same tile shows. pan {d} once on release, only if it moved. term.close {why: menu|exit}, card.close {kind, gh}. The page closing is now page.close; the report reads both. usage_report.py adds picks and entries by source, re-entry share, closes by cause and pans per active minute.
- Why: #36, #37, #38 and #40 rested on guesses (2026-10-29 log review). Next review measures.
- Status: done (PR)

### A card link with a space no longer kills the request
- Q: A link with a space ("…es from Image") passed the prefix check, and fetching its title raised http.client.InvalidURL, which isn't a ValueError on Python 3.10: the request died with a traceback, no card and no answer. Handle it how?
- A: A url or image link must be whole: no spaces or control characters (WEB_URL). An http(s) link that isn't gets "bad url: …" back. fetch_title also catches HTTPException and falls back to the host name.
- Why: seen in the server's terminal on 2026-10-30; the sender had no idea the card was lost.
- Status: done (PR)

### Bookmarks on 1-9
- Q: How to get back to the few tiles you keep using, quickly?
- A: ⋯ → Bookmark on a terminal, card or group gives it the lowest free number 1-9, shown as a badge on its caption and as a chip (number and name, click to go) in the top bar. In NORMAL that number picks it, centres it and zooms to 100% (a group is fitted); the same number again goes back to the view you came from, unless you moved since. The palette lists bookmarks first. Closing a tile drops its bookmark; they survive a reload. NORMAL only (no Alt+digit in terminals) and no automatic recent list, by choice.
- Why: the user asked for easy switching between recently used items (2026-10-30); 1 was freed by double Ctrl.
- Status: done (PR)

### The zoom shows beside the mode, and the slider is gone
- Q: Where should the zoom level show?
- A: The percentage sits beside the mode badge in the bottom-left corner, visible with or without the top bar. The top bar's zoom slider and percentage are removed; zoom is the wheel, a pinch, double Ctrl or the map.
- Why: the user asked for it (2026-10-30); the top bar keeps the filter, bookmarks and keys.
- Status: done (PR)

### The status line under the title is gone
- Q: "N windows · N terminals of our own · 3×6 workspaces · N in use · updated hh:mm:ss": still useful?
- A: No: removed. A lost server already shows in the banner after two failed polls.
- Why: the user no longer uses it, and plans to stop showing the desktop's own windows (2026-10-30).
- Status: done (PR)

### Choosing a bookmark's number
- Q: Can a bookmark go on a number you choose?
- A: Yes: ⋯ → Bookmark is now a row of 1-9. The tile's own number is lit, numbers in use are dimmed and name their tile on hover; pressing one moves that bookmark here, pressing its own takes it off. No Shift+number, by choice.
- Why: the user asked for it (2026-11-02); always the lowest free number made the numbers hard to keep in your head.
- Status: done (PR)

### / lists the matches and previews them
- Q: Can / switch to a tile from a list, the view following the one you're on, and going back if you choose none?
- A: Yes. Typing in / opens a list of up to 12 matching tiles under the box (kind, name, bookmark number). ↑↓ or a hover lights one and the view goes to it, picked (zooming in if it's too small to read). Enter or a click keeps it and clears the filter; Shift+Enter also goes into it. Esc or clicking away puts back the view and pick you started from. Enter with nothing lit still goes to the first match, as before. Chrome's own list of past searches is off (autocomplete="off").
- Why: the user asked for it (2026-11-02); the dropdown they saw was Chrome's search history, not tiles.
- Status: done (PR)

### The desktop's own windows are gone from the board
- Q: Keep showing the real GNOME/X11 windows as tiles?
- A: No. The server no longer asks X anything for the board: no window list (xprop, xdotool), no workspace photographs (xwd, convert), no workspace grid (dconf), no focusing a real window (/api/focus), no /api/screen, and no --no-focus, --no-screens or --shot-width. /api/windows now lists our terminals only; cards, groups, pings and Claude state are unchanged. --open just runs xdg-open. ping_hook.sh only knows page terminals ($BENCH_TERM). On the page: no window tiles, thumbnails or workspace cells; ↑↓←→ pick the nearest tile that way; Reset layout is gone (it only put windows back); ws2 is gone from the filter; help, footer and the architecture dialog say so. xterm_look() still reads xrdb for the terminal colours.
- Why: the user no longer uses the windows on the board (2026-11-02). About 700 lines go.
- Status: done (PR)

### Notes keep their line breaks
- **Q:** A note showed its new lines only while typing (INSERT); read back, lines ran together.
- **A:** Notes render with markdown `breaks: true`, so each typed new line shows as one. Documents stay plain markdown.
- **Why:** Markdown joins single new lines into one paragraph; a note is typed text, not a document.
- **Status:** replaced 2026-11-23 by "One markdown card, with or without a file"

### Tools file lives in tmp/, in YAML
- **Q:** A script with several kinds of runs (flags) showed as one tool. How should a project list each kind?
- **A:** In `tmp/.bench-tools.yml`, a YAML list: each tool has `name`, `run` and an optional one-line `about` (else the first line of `run`). `run: |` holds a script over several lines. It is the only source: `tmp/*.sh` scripts are no longer listed by themselves and the old top-level `.bench-tools` is not read, so the file is the whole list, in its order. A bad file shows its error when ▸ tools is opened.
- **Why:** One line of `Name: command` mixed the title and the command, and could not hold more fields or a script over several lines; YAML can grow (a description now, more later). `tmp/` is in every project and kept out of git. One source means no duplicates and no surprise entries.
- **Status:** done

### A tool can ask for a second press
- **Q:** A deploy button runs on one press; a slip should not start a deploy.
- **A:** A tool with `confirm: true` in the YAML arms on the first press (Enter or click): the button turns outlined and says "Press again to run …" for 3 s. A second press then runs it; otherwise it goes back. Tools without it run on one press as before.
- **Why:** Per tool, since a dev server you start every morning should stay one press. Read when pressed, so editing the file changes it at once.
- **Status:** done

### A tool card shows its command
- **Q:** Can a tool's card show the command line it runs?
- **A:** Yes: under the button, in monospace, the `run` from the YAML (a script over several lines shows each line). The server fills a tool card's command and `about` from the file every poll, read again only when the file changes, so an edit shows on the card at once and older cards get it too.
- **Why:** The button name alone hides which flags a press runs.
- **Status:** done

### A Claude terminal that quits stays, to resume
- **Q:** When Claude quits on purpose, can its tile stay as a placeholder to resume the session?
- **A:** Yes, for a Claude Code terminal (`c`, started as `claude`) that exits with 0 (/exit, Ctrl-D) and whose session the ping hook reported. Its tile becomes a husk, as after a restart: dimmed last output, "Claude quit" in the caption, Resume and Close. Resume runs `claude --resume <session>` in its folder, where the tile was; Close forgets it. It is kept in terms.json until closed, so it survives restarts, and is left out of the "did not survive the restart" banner. A crash (non-zero exit), or Claude started by hand in a shell, behaves as before.
- **Why:** Quitting closed the tile and the session id was only in Claude's last line.
- **Status:** done

### Cards attach to a terminal
- **Q:** Can a card moved close to a terminal (or a Claude session) stick to it?
- **A:** Yes. Drop a card against a terminal's edge (within a grid step, and alongside it): the edge lights while dragging, the card snaps just off it and shows 🔗 in its caption. From then on it follows the terminal: dragged, carried with its group, resized. Drag it off the edge to free it. Cards sent with `term` (open-here, Claude's links) start attached to that terminal. Closing the terminal frees its cards (they stay). Terminals only, not card to card; several cards can sit on one side. The attachment is kept on the card on the server (`stick: {t, side, off}`), so every page shows it.
- **Why:** A card only started beside its terminal; moving the terminal left it behind.
- **Status:** done

### Groups on the minimap
- **Q:** Can the minimap show the groups?
- **A:** Yes: each group is drawn under the tiles as a faint area with a dashed edge and its name at the top left (when there is room). The map's fit takes the groups in too, so an empty one is on it.
- **Why:** The map showed tiles only, so where one project ends and the next begins was lost at that size.
- **Status:** done

### A placeholder keeps its terminal's bookmark
- **Q:** When Claude quits, its tile becomes a placeholder, but its bookmark stopped working. Can it keep it?
- **A:** Yes. A bookmark on a terminal that became a placeholder (Claude quit, or a restart took it) points at the placeholder: the number shows on its caption, its chip and palette row stay, and the key goes to it. Resume (or Restore) moves the bookmark to the new terminal; Close removes it.
- **Why:** The bookmark still named the old terminal, which was no longer on the board, so it looked gone and did nothing.
- **Status:** done

### The same link sent again flashes its card
- **Q:** When a link is sent to the board that already has a card, can it flash that card instead of making a second one?
- **A:** Yes. Same link means the same URL ignoring a trailing `/` and a `#fragment`, the same image, or the same file path. Notes, tool and diff cards, restores and cards added from the page itself are never matched, and only cards still on the board count (a closed one gets a new card). The existing card is not moved or re-attached, even if another terminal sent it, and the view does not move. It pulses like a new arrival, and a toast "Already open: <title>" jumps to it when clicked. The API answers 200 with the card and `"repeat": true` (201 for a new one).
- **Why:** Sending the same page twice piled up duplicate cards.
- **Status:** done

### A terminal and its attached cards share a backdrop
- **Q:** Can an attached card look physically joined to its terminal, beyond the 🔗 in its caption?
- **A:** Yes: each terminal that has attached cards gets a soft backdrop behind it and its cards: one box per tile (the terminal and each card), padded by the attach gap, rounded corners. All boxes are one opaque colour (the accent at 18% over the page background; no state colours, no border), so they merge into a single outline hugging the tiles with no empty tinted gaps. It sits over group backgrounds and under tiles, ignores the mouse, follows drags, zoom and pan, and goes when the last card is detached or closed. Hidden (filtered) tiles are left out. The 🔗 stays. A small "bridge" tab across the gap was tried first and dropped: it was too small to notice and needed overflow tricks on the tile.
- **Why:** The 🔗 is easy to miss; the gap between a card and its terminal reads as "nearly touching" rather than "attached".

### An attached card's spot is worked out by each page, not stored
- **Q:** Why did an attached card flicker between its terminal and far away, and its backdrop come and go?
- **A:** Each page measures a terminal's size itself (font metrics differ, e.g. 648 vs 456 wide), and every page was saving the card's x/y it computed from that. The poll then brought the other page's value back, so the card jumped back and forth. Now an attached card's spot comes from `stuckSpot` on each page (also when the poll brings its server x/y in), and `saveLayout` does not send x/y for an attached card whose terminal is on the board. Only a card with no server spot yet (arrival) sends one; a detached card keeps and saves its own x/y.
  2026-11-20: `stuckSpot` and `stickFor` use the terminal's measured size (`termSize`) when this page has it. The poll puts the server's smaller size back before `renderCanvas` re-measures, which put a `b` card under the terminal's bottom edge for a frame.
- **Why:** The position is derived from the terminal's size, which is local; sharing a derived value between pages that disagree on its input makes them fight.
- **Status:** Done.
- **Status:** trying

### The project is called bench
- **Q:** Should the project keep the name winlist?
- **A:** No: renamed from winlist to bench on 2026-11-20, by a vote. The state folder `~/.local/state/winlist` keeps its old name so saved boards, cards and terminals survive. The `WINLIST_*` variables are still read as fallbacks (and set beside the `BENCH_*` ones in new terminals). A `winlist -> bench` symlink stays at the repo root for running processes and hooks. Ports, API paths and JSON field names are unchanged.
- **Why:** The board is more than a list of windows now. The sessions' vote favoured Corkboard (7 of 9), but the user picked bench: short, works as a command, and fits live terminals sitting beside cards. Old browser keys (`winlist.*`) and old `tmp/.winlist-tools.yml` files are still read.
- **Status:** done

### A placeholder can be resized like a terminal
- **Q:** Can a placeholder (a terminal a restart took, or one Claude quit in) be moved and resized like a live terminal?
- **A:** Yes. It is dragged by its caption, as before, and has the same corner grip. Pulling it resizes the read-only screen to whole characters (the saved output reflows), snapping to the grid when let go, and shows the same `cols×rows` tag. The size is sent to the server with its spot (`cols` and `rows` in `PATCH /api/terminals/<id>`), so a reload keeps it. Restore and Resume start the new terminal at the placeholder's current spot and size. A placeholder can also be picked (a click on it; the arrow keys no longer pick, superseded 2026-11-20, see "Arrow keys pan the board") and shows the same ring; Super+Enter then moves it a grid cell per arrow and Shift+arrows size it, saved as the mouse does. Enter and Space on it do nothing: it never takes typing, and Restore and Close stay on its buttons. (Ctrl+, on it now gives Resume/Restore and Close too, see "Keyboard for a Claude-quit placeholder".) It is still no window of the server's list, so bookmarks, the palette and search do not see it as a terminal. (Keyboard move and size added 2026-11-20.)
- **Why:** A placeholder kept its old size and could cover the tile it was restored next to, or sit too small to read.
- **Status:** trying

### Keyboard for a Claude-quit placeholder
- **Q:** Can a placeholder be closed or resumed by key, and keep the focus when Claude quits and after Resume?
- **A:** Yes, three parts. (1) Ctrl+, on a picked placeholder (NORMAL; it takes no typing, and the key works even if its screen holds the focus) opens the same ⋯-style menu: Resume (`r`; "Restore" for one a restart took) and Close placeholder (`x`). Close works as on a terminal: the first `x` arms it, the second closes. In a multi-selection, "Close N" already closed placeholders by their usual path. (2) When Claude quits in a terminal that was the picked tile or had the focus, the placeholder that replaces it becomes the picked tile (ring, NORMAL), so Ctrl+, x closes it without a click; if another tile was picked, nothing is stolen. (3) After Resume or Restore (button or menu), the new terminal is picked and typed into (INSERT) as a newly opened one is, once it appears in the list, unless you did something else meanwhile. The bulk "Restore all" on the banner does not do this. Added 2026-12-01.
- **Why:** The user wanted to close it without the mouse and not lose their place.
- **Status:** built

### Super+Enter attaches cards like a drag
- **Q:** Can a card moved with Super+Enter attach to a terminal, or come off it, as it does with the mouse?
- **A:** Yes, by the same rules and code. Each step lights the terminal edge the card would attach to; leaving the mode (Enter or Esc) attaches it there, snapped just off the edge, or detaches it if it was moved off its terminal's edge. An attached card is not pulled back to its terminal while it is in hand. A terminal moved in the mode carries its attached cards along, as a drag does. Sizing a card (Shift+arrows) relights the edge too.
- **Why:** Only the mouse could attach or detach a card, so a keyboard-only move left it loose or stuck.
- **Status:** trying

### Debug an area records a part of the board for Claude
- **Q:** When tiles misbehave (a card flickering between two spots), how does Claude get what happened?
- **A:** `d` (palette: "Debug an area") lets you drag a rectangle in board coordinates; a red dashed frame with an event count, the time and a Stop button marks it, and never blocks the tiles under it. Until you stop, it logs every `place()` that changes a tile touching the area (old and new rect, zoom, the call chain as function names, whether a drag, resize or Super+Enter is on), terminals' server size beside the page's measured one on each poll, attached cards' stick and spot when they change, each poll's start and end, and input as names only (pointer down/up with the tile id, wheel, board keys; never keys typed in a terminal, document or box). Stop sends it to `POST /api/debug`, which writes `~/.local/state/winlist/debug/<time>.jsonl` (header line first) and answers the path; a path card for it appears beside the area. Capped at 50,000 events and about 1.8 MB (the text viewer's limit is 2 MB), with a `truncated` line when it hits either.
- **Why:** The flicker needed the order of moves, polls and size disagreements, which no screenshot shows. The log is the usage log's privacy rule applied to a timeline.
- **Status:** trying

### Panning the board keeps you typing
- **Q:** While typing in a terminal, should dragging the board background to pan drop you to NORMAL?
- **A:** No. A background drag that actually moves keeps the keyboard in the terminal you were typing in (still INSERT). A still click on the background still leaves typing, and a press on another tile works as before. Leaving typing is logged as `leave` with `why` of `bg`, `tile`, `card` or `key` (Ctrl+Space, or Super+Enter from INSERT); names only, no text. Known trade-off: keys typed while a pan is in progress go to the terminal.
- **Why:** The usage log showed 121 drops to NORMAL in a week from panning, each costing an Enter to get back.
- **Status:** trying

### A tool button knows its run is still going
- **Q:** Pressing a tool button always starts a new terminal. Can the button show that its last run is still going, and not start another?
- **A:** Yes. The button remembers the terminal it started (`run` on its card, kept by the server, so a reload or another page knows it). While that run's COMMAND is going the button shows a dot and "running", and pressing it brings that terminal into view, picked, instead of starting another. Shift+press, or the ↻ beside it, restarts: Ctrl-C to the old terminal, close it, start afresh; a `confirm: true` tool still wants the second press for that. "Running" means the command, not the terminal: the wrapper prints an OSC 777 `bench-tool-done` marker when the command ends, just before the leftover shell starts, and the page notes it from the terminal's output (a reload replays the scrollback, so it is found again). After that, or when the terminal is closed, ended, or only a husk after a reboot, the button is idle and pressing it runs the tool afresh (Restart bench, Deploy).
- **Why:** The leftover shell keeps a finished one-shot tool's terminal open, so "terminal open" would have kept those buttons stuck on running. A marker in the output needs no change to pty_server. Until a terminal is first drawn after a reload, a finished run may show as running for a moment.
- **Amended 2026-12-01:** pressing a running button no longer brings a separate terminal into view; it expands the card (see "A tool's terminal lives inside its card"). The done marker now carries the exit code and the seconds.
- **Status:** trying

### A tool's terminal lives inside its card
- **Q:** Pressing a tool opened a separate terminal tile beside its button. Can the card hold the run instead?
- **A:** Yes. The collapsed card shows the button, then the state: a spinner and "Running", then ✅ or ❌ with the time (and the exit code on a failure). Under it, the latest non-empty line the run printed (ANSI stripped, live), the steps and the links. ▸ expands the card: the tool's own terminal tile is parked inside it, under the header, and moves, rises and grows with the card; ▾ folds it away (hidden, still running). It is the same terminal as any other (typing, INSERT, scrolling, PgUp/PgDn, fonts, its resize grip), so a tool that asks something is answered by expanding and typing. Expanded is kept on the card on the server (`open`), like `run`. Pressing a running button expands it; Shift+press or ↻ restarts; `confirm: true` still wants the second press. ■ Stop (while running) sends Ctrl-C to the terminal. Removing the card closes its terminal (its menu already asks twice). A card from before, whose terminal is still open, parks it the same way. Scripts talk to the card with OSC 777 markers, invisible in the terminal and read from its output like the done marker (so a reload finds them again): `bench-tool-done;<exit code>;<seconds>` (added by the wrapper; the old bare marker still reads, as success), `bench-tool-step;<name>` (earlier steps show ✓, the latest spins, and takes ✓ or ✗ from the exit code; the last 6 show) and `bench-tool-link;<url>;<label>` (label optional; http(s) only; same url once; the last 4 show; click opens it in a new tab). From bash: `printf '\e]777;bench-tool-step;%s\a' "Build"` and `printf '\e]777;bench-tool-link;%s;%s\a' "$url" "Preview"`. A `;` in a url would cut it.
- **Why:** The state of a run and its output belong with its button; a second tile to find, close and tidy was the cost of every press.
- **Status:** trying
- **Notes:** A parked terminal's spot and an expanded card's size are worked out by each page from its own zoom (the card's text is screen size, the terminal scales), and are not saved to the server, for the reason given under "An attached card's spot is worked out by each page". A script that calls `exit` itself ends the terminal before the done marker, as before.
- **Amended 2026-12-01:** folded cards resize like other cards (the size is saved on the card); expanded ones follow their terminal's size.

### Stop and close always end the whole tool; one run per card
- **Q:** Stop did nothing without an open socket, closing could leave a child that ignores SIGHUP running, and a press could start two runs.
- **A:** Stop sends Ctrl-C over the terminal's socket when it is open; otherwise it asks the server, which sends SIGINT to the run's whole process group (INT only), and toasts "Couldn't stop <tool>" if neither works. Close sends SIGHUP, then three seconds later SIGKILL to the group, always, using the group id noted at start, so it still works after the shell itself has exited. Starting a tool names its card, and the server starts nothing while that card's run is still going (command not finished): it answers with the running terminal instead. Restart closes the old run first, and a finished run (only its shell left) does not block. The page also holds the button busy for the whole press.
- **Why:** Two tabs, or a press between the tools fetch and the start, got past the page-only guard. A server-side check, start and note on the card in one step cannot be raced.
- **Status:** trying
- **Notes:** The group id of an ended session is not signalled after 30 seconds, in case the number was reused.

### Shift+click selects several; `.` opens the menu, `x` twice closes
- **Replaced 2026-11-23:** the menu key is now Ctrl+, (see "Ctrl+, opens a terminal's menu while typing; dmb shortcuts"); plain `.` is retired.
- **Q:** Can several tiles be closed at once, without a bare key that closes by accident?
- **A:** Shift+click adds a tile to, or takes it from, a selection (same ring as a pick; "N selected" shows from two). Plain click or background click or Esc clears it. `.` in NORMAL opens the ⋯ menu of the picked tile (with several: of the last added); every item shows its key and Close is `x`. With several selected the item reads "Close N"; the first `x` (or click) only arms it ("Close 3 (1 terminal)? x again"), the second closes them all by each kind's usual close path, leaves nothing picked and does not move the view, and toasts "Closed N". A drag still moves only the tile grabbed. Added 2026-11-20.
- **Why:** A bare `x` would close tiles by accident; the second press is the confirmation, so there is no dialog. Moving the selection together was explicitly not wanted.
- **Status:** trying

### Arrow keys pan the board
- **Q:** What do the arrow keys do in NORMAL now that they no longer pick a tile?
- **A:** Pan the board a quarter of the view (Shift: three quarters). hjkl do nothing in NORMAL. Super+Enter keeps arrows and hjkl for moving and sizing. Supersedes picking the nearest tile with arrows/hjkl (2026-11-20). Picking is by click, the `/` list, bookmarks or the palette.
- **Why:** The user dropped arrow picking.
- **Status:** trying

### Terminals use Unicode 11 character widths
- **Q:** Why did lines with emoji (✅ 👉) show typos: stray letters, missing or doubled spaces?
- **A:** Load the Unicode 11 addon into every terminal and switch to its widths, so emoji are two cells wide. If the addon fails to load, the terminal still works with the default widths. Added 2026-11-23.
- **Why:** Claude Code measures emoji as 2 cells; xterm drew them as 1, so its line redraws landed in the wrong columns.
- **Status:** trying

### Rename a link card
- **Q:** A link card whose title can't be fetched only shows its host. Can it be renamed?
- **A:** Yes: ⋯ → Rename (r) or double-click the title. Empty brings back the automatic title. Added 2026-11-23.
- **Why:** Logged-in pages like claude.ai artifacts give no title.
- **Status:** built

### Cards show who a ticket is assigned to
- **Q:** Show who a ticket is assigned to on its card?
- **A:** Yes: `@login` beside the state badge (comma-separated when several), nothing when unassigned. Applies to issue and PR cards. Added 2026-11-23.
- **Why:** See at a glance whose ticket it is.
- **Status:** built

### Link cards show their title once
- **Q:** Why does a link card show its title twice?
- **A:** The caption keeps it; the body shows only icon and address. Rename edits the caption title; double-click finds the title by the point under the pointer, since the drag's capture made the event target the tile and rename never fired. Added 2026-11-23.
- **Why:** The body title predates the caption and repeated it.
- **Status:** built

### Arrows move within an open ⋯ menu
- **Q:** With a ⋯ menu open, should ↑↓ move within it?
- **A:** Yes; ↑↓ move a highlight, Enter presses it; arrows don't reach the board while the menu is open. Added 2026-11-23.
- **Why:** They moved the board's selection, which looked like switching tiles.
- **Status:** built

### Document cards can be edited
- **Q:** Can a markdown card be edited?
- **A:** Yes, as plain text: double-click or Enter opens the raw file in place; leaving saves it; a file changed outside meanwhile is not overwritten. Added 2026-11-23.
- **Why:** Fix a doc without leaving the board.
- **Status:** built

### One markdown card, with or without a file
- **Q:** Keep notes separate from markdown files?
- **A:** No: one markdown card; its text lives in a file or on the board. Both render as normal markdown (no forced line breaks) and edit as plain text. Old notes carry over. Added 2026-11-23.
- **Why:** One kind of card, never told apart as plain text.
- **Status:** built

### A markdown card with its text in one step
- **Q:** Can Claude put text on the bench without writing a file, in one request?
- **A:** Yes: send note with its text; one request makes the filled card. "show it on the bench" means no file; a file only when asked to save. Added 2026-11-23.
- **Why:** Two steps could leave an empty card if the second failed.
- **Status:** built

### Markdown cards show where they live
- **Q:** How to see which file a markdown card shows?
- **A:** A small line at the top of the card: the file path (~ for home), or "on the board (no file)". Added 2026-11-23.
- **A (also):** The path line can be selected with the mouse (no drag, double-click selects). ⋯ → Copy path (p) / Copy name (n) on cards with a file.
- **Why:** Two cards can look alike; the user needs the location.
- **Status:** built

### Ctrl+, opens a terminal's menu while typing; dmb shortcuts
- **Q:** How to add dmb20/100/200 to a Claude prompt without the mouse or leaving INSERT?
- **A:** Ctrl+, is the only menu key, in NORMAL (the picked tile, or the bulk menu titled "N selected") and INSERT; plain `.` is retired. From INSERT it opens the ⋯ menu; on Claude terminals s opens the Shortcuts submenu (the fixed dmb submenu of this entry was replaced 2026-11-23, see "Shortcuts you define, on Claude terminals"); Backspace goes back; focus stays in the terminal. Ctrl+, is not a documented Claude Code shortcut, and the page catches it first. Ctrl+, was chosen because IBus uses Ctrl+. and Ctrl+; for emoji typing (it then eats the menu's keys); Ctrl+/ was avoided because terminals turn it into Ctrl+_ (Claude Code undo). Rejected: buttons on the terminal, Alt+digit hotkeys, shorter words in CLAUDE.md, sending via Claude's cross-session socket (arrives labelled as another session, not the user). Added 2026-11-23.
- **Why:** The user uses dmb often and wants keyboard only.
- **Status:** built

### Shortcuts you define, on Claude terminals
- **Q:** Can the dmb shortcuts be defined on the bench instead of in Claude's instructions, and other kinds too?
- **A:** Yes: a markdown table of Name / Key / Send / Text, shown and edited as a markdown card; Ctrl+, s lists them on Claude terminals; picking one types its full text (and presses Enter when Send is yes). Starts with dmb10/20/100/200; "Edit shortcuts" (e) puts the file beside the terminal. Added 2026-11-23.
- **A (also):** A terminal counts as Claude's when a hook has reported its state or a claude process runs under its shell, so the row survives a server restart. The state badge still follows hooks only.
- **A (also):** Enter is sent separately, after a short pause (80 ms), because Claude Code reads a chunk with Enter in it as a paste and the Enter becomes a newline.
- **Why:** The bench types the whole instruction, so Claude needs no rule for it; the user can add their own.
- **Status:** built

### Markdown cards show their scrollbar in NORMAL
- **Q:** Why does a markdown card show no scrollbar in NORMAL, when PageUp/PageDown scroll it?
- **A:** The scrollbar now shows in NORMAL so you can see where PageUp/PageDown has taken you. The mouse wheel and dragging the bar still do nothing (the card is a tile; pointer-events stay off). Added 2026-11-23.
- **Why:** Keyboard scrolling without a visible position left you lost in a long note.
- **Status:** built

### Link cards can open a local HTML file
- **Q:** Why can't a link card open a local HTML file?
- **A:** Link cards accept file:// links; clicking one asks the bench server to run open-here on it (POST /api/open with the card's id), because Chrome blocks web pages from opening local files. Web links still open in the page. Added 2026-11-30.
- **Why:** A Claude agent could open a local report but the bench couldn't.
- **Status:** built

### Copy and paste in terminals
- **Q:** Can a terminal's selection be copied with Ctrl+Shift+C, as in GNOME Terminal?
- **A:** Yes, in terminals only (not cards, documents or notes), a tool's terminal inside its card included: Ctrl+Shift+C copies the whole selection, rows scrolled out of view too; Ctrl+Shift+V pastes (bracketed where the program asks); finishing a selection copies it without a toast. Mouse behaviour is unchanged: where a program takes the mouse, as Claude Code does, Shift+drag selects. Added 2026-12-25.
- **Why:** The user copies with Ctrl+Shift+C in their desktop terminal and wants it to work even when part of the selection is not visible.
- **Status:** built
