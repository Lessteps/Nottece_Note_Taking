# Changelog

*[Leer en español](translations/es/CHANGELOG.md)*

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow [SemVer](https://semver.org/).

## [Unreleased]

### Changed
- **Notes and Tasks are now modules**: both come installed, and you can uninstall the ones you do not use from the Store. They install again without a connection. The Calendar is always there.
  - Uninstalling Notes never touches your notes, and the other modules still open the ones they use. Its explorer, tags, graph, daily note and templates leave with it.
  - Your tasks stay in the vault unless you choose to move them to its trash.

### Fixed
- Home: creating a task or unticking one failed with "Estado inválido.". The tasks of today also stay in the list once they are done, so a tick by mistake can be undone.
- The count of Tasks in the sidebar has only the ones due today that are not done.
- Tasks: a reminder also shows as a desktop notification, only once, and clicking it opens Tasks. Tasks already done no longer remind.
- The installed modules reach the system again: choosing a folder in Projects, adding photos and videos in Exercise, and opening links from the Web Browser.
- Calendar: the time inside each event is easier to read in the light theme.

## [0.2.0] - 2026-12-22

Upgrading from 0.1.0: Exercise, Finance, Nutrition, Projects, Goals, Habits, Mentor and the English player are no longer built in. **Your data stays in your vault**; when you open the app it offers to install the ones you were using.

### Added
- **Optional modules**: Exercise, Finance, Nutrition, Projects, Goals, Habits, Mentor, the English player and a meeting-notes template are now installed separately, so each person keeps only what they use. Uninstalling one asks what to do with its data: keep it, so it is back if you reinstall, or move it to the vault trash. **Store → Trash** restores it, deletes it for good, or empties the whole trash to free up space.
- Exercise: log every set, with RPE/RIR; start and finish a session with a summary; supersets and circuits; named routines for any day; cardio by time, distance and pace.
- Exercise: suggested loads, record alerts, deload detection, weekly sets per muscle, a plate calculator, body measurements and progress photos.
- Exercise: a morning check-in that adapts today's session and explains why, desktop reminders, and import of your history from a Strong or Hevy CSV.
- Finance: accounts, transfers, credit cards, split movements and tags.
- Finance: receipt scanner (camera, pasted image, PDF, or your phone through a QR code on the local network) with a receipts gallery.
- Finance: amount that is safe to spend, budget rollover, and upcoming payments, with alerts you can turn off.
- Finance: net worth history, debt payoff planner, cash flow forecast, and an executive summary with several currencies and automatic rules.
- Mentor: **Atomic Learning**, a path of short lessons where each phase opens when the previous one is mastered, with spaced review, phase exams and an optional portfolio in your own GitHub repository.
- Mentor: **Skill Gym**, practice by skill with an exercise runner, a review queue and exams.
- Mentor: a project map of the whole plan, a search across all areas and topics, and a testing mode that saves nothing.
- Practice: a code editor with a live terminal inside the exercises, and local grading without AI when the answer can be checked by itself.
- Calendar and Goals: schedule your daily goals in the free hours of the day, and link goals to the phases of a Mentor plan.
- Session: the open tabs, drafts and position are kept when the app is reloaded with Ctrl+R.
- Mentor: an always-current **master syllabus** for AIs and people — `00 Master syllabus.md` and its JSON twin in each study space. One file with every route (plan) → area → subject → topic → piece, with number, time, plan week and state (theory, map, practice, exercises, done), plus the library of topics not in any plan. It is rewritten by the app every time the plan syncs (only when its content changed) and can be regenerated with `mentor_master_syllabus`.
- Mentor: create a plan with another AI (Antigravity or a chat) with no API key or local model. NoteVault writes the request into the vault and validates the answer before creating the plan.
- **Settings** is now one window for the whole app, with sections and a search box: vault, theme and interface size, AI, reminders, keyboard shortcuts, modules, performance, and version with a button to look for updates. You can choose the folder of the daily notes, its template and the templates folder for each vault. `Ctrl+,` opens it.
- **AI on your computer**: Settings → AI finds what you already have and connects it with one click, without an API key: Claude Code, Codex, Antigravity (its `agy` CLI) and OpenCode 2 with the session they already have, and Ollama, LM Studio, Jan and other local servers that are running. The installed tools are used as a chat: they cannot run commands or change your files. Each provider now keeps its own key, address and model.
- **A chat that gets things done**: tell the assistant several things at once («I spent 15,000 at the supermarket, I train tomorrow at 7 and I pay the electricity on Friday») and it proposes each change as a card, in any module you have installed: tasks, calendar, notes, vocabulary, Exercise, Finance, Nutrition, Projects, Goals, Habits, study time in Mentor and texts for the English player. Apply them one by one or all together, and undo any of them; undoing never overwrites what you changed later. The chat sees nothing of a module until you allow it, and tells you whether it goes to your provider or stays on your computer. **Settings → AI → Permissions** has it all in one place: for each module, nothing, only see, or see and propose changes; whether it may browse alone; whether it receives the open note; and what it always asks you.
- **The chat knows your whole history and handles the app**: ask about any date in any module («how much did I spend in March?», «how many times did I train this year?») and it looks it up and adds it up before answering, showing you what it consulted. It searches and reads all your notes, and can correct, move, rename or delete one. It can delete goals, projects, habits, study plans and other big things. It changes the theme, the size and other settings, installs or removes modules, takes you to any screen. Everything is still a card you accept; deletions can be undone. It never sees your API keys, never changes its own permissions, and shows the whole address of a page before opening it.
- **The chat uses the browser with you**: ask «find me a bread recipe and tell me how long it takes» and it searches, enters a result, scrolls, goes back, follows links, presses buttons and fills in forms. Each page, click and form is a card that shows where it goes and everything it will write; once you accept it, the chat reads what came up and goes on by itself. When it has to look for something, **one permission is enough for the whole task**: it searches, reads several results at once and answers, and still asks before pressing buttons, sending forms or opening other addresses. You can stop it at any moment. It searches in Google, and goes on in DuckDuckGo if Google asks for a robot test; choose the search engine in Settings → General. Reading, scrolling and going back need no card. Passwords, cards, codes and robot tests are always yours to type.
- **Pages without a background are readable in the dark theme**, and opening again an address you had left takes you back to it.
- **Instructions for the AI** moved from the right strip to Settings, under AI. Besides notes, maps, practice and exercises, you can now edit how the syllabus and new topics are made, go back to the original text, and add, change or delete your own instructions. What you have not saved is kept when you close the window.
- **Store**, in the right-hand strip: every module with its description, size and state, a search box and filters, and buttons to install, open, update or uninstall it. Downloads show their progress and can be cancelled. Each module has a page with screenshots, what it does and what data it keeps.
- **Community modules** in the Store: anyone can propose one, and it appears only after it is reviewed. They run isolated, without internet, and only with the permissions you accept. See [`community-modules/`](community-modules/README.md).
- **Add-ons** in the Store, a section for what serves the whole app. The **web browser** is now one of them: install it only if you use it. Your bookmarks, history and limits stay in your vault, and without it links open in your own browser.
- **Voice dictation**, another add-on: a microphone in every chat of the app. Speak in Spanish or English and your words are written in the box for you to check before sending. It works without internet and your voice never leaves your computer. Choose among **three voice models**, and change whenever you want: a precise one that tells both languages apart by itself (672 MB), and two light ones for computers with little memory, for Spanish (132 MB) and for English (287 MB).
- **Projects, now with a way of working**: start from a template (software, marketing, classes, events or clients), keep what is not planned yet in a backlog, and work in cycles of 1, 2 or 4 weeks, where what you do not finish passes to the next one by itself. **My work** gathers what is late, due today and blocked from every project. Tasks can have a person in charge, wait for other tasks, and keep comments and a history of every change. Projects you already have work as before; sharing a project with other people is not available yet.
- **Software projects**: epics with a colour and their progress, stories (“As… I want… so that…”), acceptance criteria, effort points and bugs with their severity and the steps to repeat them. A project has them when it starts from the software template or when it is turned on in its settings; the others stay as they are.
- **Move from Jira, and from an idea to an epic**: import a Jira export, or any CSV with a task per row, as a project with its keys, epics, people, points and versions, after seeing what will be created. In a software project, your AI turns an idea into an epic with its stories, points and acceptance criteria; you correct it before anything is created, and it also works by copying and pasting with any other AI.
- **Projects that move by themselves**: an **inbox** keeps what you write down quickly until you decide if it goes to the backlog, to a cycle or nowhere; it does not count as work meanwhile. The board can be split in **lanes** by epic, person or priority, with detailed or compact cards. And **automatic rules** do the routine: close an epic when everything in it is finished, raise the priority of what is overdue, or give to someone what enters a column. None is on until you add it, and the history of each task tells what a rule did.
- **A new project that starts with something**: choose what you are going to begin among eight templates (software, marketing, design, clients, classes, event, personal or blank) and see your board take shape while you name it. Each one brings its own columns, first tasks, types, fields and automatic rules, and you keep only what you want. With a delivery date, the first tasks get theirs, counted back from it.
- **Projects that adapt to your team**: task types and fields of your own, such as Client or Channel; filters kept with a name, the same in the board and the list; and changes in several tasks at once, from their status to their labels.
- **Plan and measure a software project**: versions that write their own notes with what was finished, a limit for each column that warns when it is passed, a retrospective when a cycle ends, and a road map of the epics. The summary shows what is left of the cycle, the velocity and how long a task takes, and planning warns when a cycle has more points than you usually finish.
- Welcome: the first time, a bar at the top asks which modules you want to use. It does not block the app and you can skip it.
- **App updates**: the app looks for new versions, downloads them in the background and installs them when you close it, or right away with **Restart now**. The `.deb` asks for your password first, and the portable version only tells you there is a new one. If you come from 0.1.0, install this version by hand one last time.
- Modules: the ones you installed now update by themselves after an app update. Without connection the app opens anyway, the module shows as "Update pending" with your data intact, and it retries on its own.
- Modules: if your vault has data of a module that is not installed (for example, coming from 0.1.0, which had them all built in), the app offers to install it. "Not now" is remembered.

### Changed
- The Calendar and the browser open from the strip on the right edge, in every screen, instead of the sidebar. Inside the browser, its button shows or hides the list of pages. Mentor opens only from the sidebar.
- Finance: new design for every screen.
- Studying works without Mentor: notes, topics, exercises and reviews stay in the app. Plans, the agenda, the study clock and the Mentor chat go with the module, and a plan that was running stays paused until you install it again.
- Exercise: the time of each exercise in the calendar now belongs to Exercise, so it works without Habits. The ones you had set are kept.
- Goals: a simpler design, in the style of Projects.
- Performance: screens load only when they are needed, and less lag and memory use in Mentor, Goals, Pomodoro and the side panels.

### Removed
- The old dictation button of the assistant, which was always disabled. The new one comes with the voice dictation add-on.
- The screenshot tool: its button in the right strip and the `Ctrl+Alt+S` shortcut. Pasting an image into a note still works, and the screenshots you took stay in your vault.

### Security
- Every window that can reach the app's functions runs sandboxed, and each request is checked for its origin and content.
- Skill Gym logic exercises run isolated from the rest of the computer.
- Built-in browser: your site restrictions also apply to pages embedded in others. Paths that leave the vault through symbolic links are refused.
- Trusted folders and files now count only for the vault that trusted them: you may be asked for them once more in your other vaults.
- The AI key is also encrypted on Linux desktops other than GNOME and KDE.

### Fixed
- Web browser: **the daily limit of a site closes the page when the time runs out**, not only when you open another one, and it only counts while the page is on screen. New bookmarks, visits and time show at once; the history keeps the title of each page and the videos or sections you move through inside a site, and rules block them too. Opening a bookmark no longer sends you back to the page before.
- AI: your own instructions for a subject never reached the AI when it wrote notes, practice plans or exercises, and long practice instructions were cut after the first lines. Now they are always followed.
- AI: the newer Claude and OpenAI models rejected every message because of settings they no longer accept. The models offered by default are current again (OpenAI retires `gpt-4o` on January 14, 2027), Claude lists the models of your account, and a wrong key, a retired model or an answer cut short now say what to do.
- Exercise: setting the calendar time of one exercise no longer deletes the times of the others.
- Data safety: files are now written in one step, so a power cut or a crash no longer leaves them half written.
- Finance: the assistant can schedule weekly, monthly and yearly expenses; they failed with «Regla de repetición inválida».
- Finance: the assistant no longer edits or deletes a movement it cannot identify with certainty.
- Dates: "today" is always your local day, not the UTC one.
- Vault: files changed or deleted outside the app show up without restarting it.
- Readability: in the light theme, text in color (amounts, categories, labels, macros, calendar events, code), also in dialogs and exercises, is now dark enough to read, following the 4.5:1 contrast of WCAG AA. Secondary text is also clearer in both themes. An automatic test walks the main screens of every module to keep it that way.
- Habits: in the light theme, the titles of the daily view and the activity matrix were white on beige, and the empty days of the matrix were black.
- Dialogs: opening one moves the keyboard focus into it, Tab stays inside, Escape closes only the top one, and the focus returns to where it was.
- Dialogs: the same now applies to the ones with their own design (event editor, routines, issue and submeta detail, command palette, note switcher, version history, workout timer and others). The ones you could not close with Escape now do, except exams, the plan review and the session log you must fill in.
- Overview: with no habits it shows 0/0 instead of a made-up 0/5.
- Overview: removed the fixed "YN" initials from the habits panel; they belonged to nobody.
- Dependencies: KaTeX updated to 0.19.1, which fixes a low-severity vulnerability (GHSA-238p-pmpm-9mq7).
- Overview: the habits panel and the finished issues no longer mix English and Spanish.
- Mentor: creating or renaming a subject, moving topics to a new one, and renaming or moving a topic folder, now ask for the name in an app dialog. Before, these buttons failed because the desktop app does not support the browser prompt.
- Nutrition: the icons of the small buttons (day arrows, water, edit and delete) are no longer squashed.
- Data safety: a damaged JSON file in the vault (cut by a crash, or with sync conflict markers) is no longer erased by the next save. A copy is kept next to it as `<name>.json.corrupt-<date>`.
- Data safety: Ctrl+R saves pending edits before relaunching. Closing a window or a tab, quitting, or switching vaults asks first when a note could not be saved (for example, in conflict with the version on disk).
- Editor: typing no longer lags in big vaults. In a vault of ~10,000 notes every autosave froze the app for 2–3 s (the main process re-read plans, topics and statistics because it took the app's own save for an outside change). The app now recognizes its own saves, skips the tree refresh for them, and the topic snapshot is computed in a single pass instead of once per topic × exercise × note. Measured on a 10,000-note vault: 129–190 ms per keystroke → 30 ms (the same as an empty vault).
- Mentor: the plan sync now detects the new pieces of **language** areas (`2.1 Python`, `2.2 JavaScript`, `2.3 TypeScript`) and of any area already in the plan, and adds them next to their siblings (same subplan and group as their chapter). Before, the “coarse chapters” notice never went away after breaking a language into pieces.
- Mentor: the sync no longer marks as “offered” the topics that did not fit in its 400-per-pass cap, so the rest are added on the next pass instead of being lost.

## [0.1.0] - 2026-11-01

### Added
- First public release of the code under GPL-3.0-or-later.
- Public documentation with MkDocs, a website and community files.
- Skills: panel to view and edit the generation instructions, with a 3-version history and automatic detection of outdated pieces.
- Mentor: the plan always fits the start and end dates, and each subject shows the pace needed.
- Topic theory organized into three functional modules: what it is, how it is organized and how it acts in the real world.

### Changed
- License: from Apache-2.0 to GPL-3.0-or-later.
- Overview: the streak, savings and charts show real data (they used to show sample values).
- Windows installer with an icon and the name `NoteVault-Setup-<version>.exe`.

### Fixed
- The JavaScript step-by-step debugger no longer times out on long programs.
