# Assistants: one chat, one profile per module

The right panel is one chat for the whole app. It opens with the assistant of the module on screen,
and the name at the top is a menu to pick another one without leaving the module. Modules without an
assistant of their own get the general one.

Every assistant can also change data: one message may propose several changes, in one module or in many
(«Gasté 15.000 en el súper, mañana entreno a las 7 y el viernes pago la luz»). Each change is a card with
«Aplicar», «Descartar» and, once applied, «Deshacer».

| Piece | File | Lives in |
|---|---|---|
| Who can answer (name, icon) and who answers now | `frontend/src/components/assistant/assistants.ts` | App |
| Panel: messages, copy and paste, history, cards | `frontend/src/components/assistant/ModuleAssistant.tsx` | App |
| Who was picked, by hand or by an action | `frontend/src/store/assistantChoice.ts` | App |
| State: streaming, saving, leaving a conversation | `frontend/src/store/moduleChat.ts` | App |
| Requests, titles, cancelling, conversations on disk | `frontend/src/api/moduleChat.ts` | Bundled in each module's backend |
| Cards of an answer, apply all, undo | `frontend/src/components/assistant/ActionCards.tsx` | App |
| Permission of each module | `frontend/src/components/assistant/ChatAccess.tsx` | App |
| Previewing, applying and undoing a card | `frontend/src/api/modules/chatActions.ts` | App |
| Undo: what changed on disk, without touching later changes | `frontend/src/core/changeSet.ts` | App |
| What a module lets the chat do: data, actions, checks | `frontend/src/api/skills/<module>.ts` | Module (tasks, calendar, notes, vocabulary, the app and the browser: app) |
| Profile: what it knows, how it presents itself | the module (`NutritionCoachAssistant.tsx`, `nutritionCoach.ts`…) | Module |

Uninstalling a module takes its assistant with it. Its conversations stay in `~/.notevault/`.

## Give a module its assistant

1. Backend: `moduleChat(app, { prefix, module, name, untitled, dir, systemPrompt })`. Spread its `methods` in the
   module API and return its `shutdown` as `_shutdown_<module>_coach`, called from `src/api/registry.ts`.
2. Wire: add the `<prefix>_*` calls to `src/lib/bridge.ts` and create the store with `createModuleChat`.
3. Panel: write an `AssistantProfile` (intro, suggestions, badges) and render `ModuleAssistant`.
4. Register its name in `assistants.ts`, load it in `AssistantPanel.tsx`, and add its component to the
   module's `entries` in `tools/build-exercise-delivery.mjs`.
5. Add it to the lists of `src/api/moduleChat.test.ts` and `src/store/moduleChat.test.ts`: the shared rules
   (nothing is lost, answers never land in another conversation, copy and paste) then cover it.

## Let the chat change a module

A module does not need its own assistant for this. Write an `AssistantSkill` (`src/core/assistantSkill.ts`) in
`src/api/skills/<module>.ts` and return it from the provider as `_assistant_skill_<id>`:

| Field | What it is |
|---|---|
| `fence` | Language of its blocks, `<something>-action`. Published conversations keep it, so do not rename it |
| `writes` | Folders its actions write: the undo looks only there |
| `context()` | Its data right now, in a few lines with exact names and ids. It travels in every question |
| `guide` | One example per action. The tests check that every example is an action it knows |
| `prepare(proposal)` | Checks the proposal and returns the card and what applying it does. It never guesses: `pick` fails when there is no match or more than one |
| `undo(data)` | Only when files cannot tell the change apart, such as the marks of a day of habits, or when a whole folder went to the trash (`trashed` and `untrash` in `src/core/store.ts`) |
| `asks`, `ask(query)` | What does not fit in `context`: any date, any search. `asks` has one example per question, in blocks `<something>-consulta`; `ask` only reads, and answers in plain text with its totals already added up |
| `sees` | What reaches the AI if the person allows it, when the name does not say it |

An action may return `open` instead of `run`: a screen, a section of Settings, a note or a web page. The interface
goes there when the person presses the card. `page: true` marks an action that uses the open web page: it cannot be
undone and its card is shown whole.

The skill travels in the backend of its module. The chat asks which ones are installed on every question, so
any set of modules works, also none, and a card whose module is missing says so and works again when it is back.
Then add its round trip (apply, look, undo, same vault) to `src/api/skills/skills.test.ts`. A screen that keeps
its own copy of the data reloads it with `onDataChange` or `useDataVersion` (`src/lib/dataChanged.ts`).

### Looking things up

The model writes a `-consulta` block and stops; the app answers it as one more turn and the model goes on, up to six
times (`src/api/chatLookups.ts`). It is only text, so it works with every provider, copy and paste included. The
person sees which questions were asked under «Datos consultados». Add the questions of a module to
`src/api/skills/lookups.test.ts`.

### The app and the browser

`src/api/skills/app.ts` and `web.ts` are always there. What only the desktop process can do (size, installing,
the text of the open page) is `DesktopHost` (`src/core/desktopHost.ts`, `electron/desktopHost.ts`). The settings the
chat may change are listed one by one in `app.ts`. The keys of the AI and what the chat may see are not among them.

How the chat uses a page:

1. `src/core/pageTool.ts` runs inside the page, in a JavaScript world apart from the site's own. It returns the text and
   numbers the links, buttons and fields. A number keeps its element while the page is the same, and `view` names the page.
2. `web-consulta` reads (`page`) or moves (`move`: scroll, back, forward). `web-action` proposes `click` and `fill`, with
   that `view` and those numbers.
3. An accepted card is checked again inside the page: if the element is gone, or now says or links to something else,
   nothing is done.
4. When the card of the last answer opens or uses a page, the chat goes on by itself: it sends `GO_ON`
   (`src/lib/chatActions.ts`) and `chatWithLookups` puts the new page in front of the model. With copy and paste, the
   page is left copied for the same chat.

Browsing alone: the card `browse` accepts one task (`src/api/webTask.ts`). Until it answers, `web-consulta` also takes
`search` (a text, up to 200 characters) and `enter` (numbers of links of the last reading). One link opens in front of
the person; several are read at once in hidden pages (`readApart` in `electron/browserManager.ts`) that download
nothing, open no windows and are closed afterwards. The task is tied to the conversation with that card, is only in
memory, lasts 10 minutes without an answer from the person, and ends with the answer, a new question or «Detener». The
permission is asked before each step, so ending it also ends what an answer was doing.

It searches with the engine of Settings → General. When Google asks for a robot test, that search goes on in
DuckDuckGo, and Google is left alone for an hour.

It does not see what is inside frames of other sites, nor closed web components.

## Rules

- An answer only proposes: nothing is saved until the person accepts the card.
- Nothing of a module is sent to the AI before the person allows it. The general chat asks once per module, and
  Settings → Inteligencia artificial → Permisos changes the answer. A module's own assistant always knows its own
  module, and needs no permission for it.
- There are three levels (`chat_access` in the settings): nothing (`false`, or no answer yet), only see (`"see"`: data
  and lookups, no actions in the prompt) and also propose (`true`). The level is checked again when a card is shown and
  when it is applied, so a card of another day does not outlive its permission. Undoing needs none.
- Choosing a file lets the chat read it. Writing in it, and the modes that create files, need Notas in the third level.
- An assistant takes data of another module only with that module's permission (`nutritionCoach.ts` and Ejercicio).
- Browsing alone can be turned off there (`chat_browse_alone`); that also ends the task in progress. There is no
  "always allow": a page could try to give orders, and the permission per task is what limits them.
- Looking something up needs the same permission as the summary, and never writes. Only going back or
  scrolling in the open page may load something, from that same site.
- Nothing is pressed, written or sent in a page without its card. The card says what the app read in the page, not
  what the model says about it, and shows whole every value to be written.
- Alone, the chat only searches and follows links of the page it has read. Buttons, forms, addresses the model writes,
  links that look like they do something (log out, delete, buy, unsubscribe) and links from the web to the local network
  still need their own card. `browserManager` also stops, before it leaves, any document of the local network, whether a
  redirect or the address of a name leads there.
- Passwords, card data, one-time codes and files are only typed by the person; the page code refuses them too.
- No web page opens without its card, and the card shows the whole address: an address can carry data out.
- Applying a card twice does it once: `~/.notevault/chat_actions.json` remembers what each card did in each vault.
- Undoing never overwrites what the person changed later: it says so and leaves everything as it is.
- Food allergies and restrictions are read with `src/core/foodRestrictions.ts`. An assistant that may talk
  about food receives them, and when Alimentación is not installed it is told that it does not know them.
- Mentor and the notes assistant keep their own conversation. They share only the header.
- The app's own window may read the clipboard («Pegar respuesta»). Web pages and community modules may not.
