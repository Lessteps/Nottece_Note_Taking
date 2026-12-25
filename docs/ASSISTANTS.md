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
| What a module lets the chat do: data, actions, checks | `frontend/src/api/skills/<module>.ts` | Module (tasks, calendar, notes and vocabulary: app) |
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
| `undo(data)` | Only when files cannot tell the change apart, such as the marks of a day of habits |

The skill travels in the backend of its module. The chat asks which ones are installed on every question, so
any set of modules works, also none, and a card whose module is missing says so and works again when it is back.
Then add its round trip (apply, look, undo, same vault) to `src/api/skills/skills.test.ts`. A screen that keeps
its own copy of the data reloads it with `onDataChange` or `useDataVersion` (`src/lib/dataChanged.ts`).

## Rules

- An answer only proposes: nothing is saved until the person accepts the card.
- Nothing of a module is sent to the AI before the person allows it. The general chat asks once per module, and
  Settings → Inteligencia artificial → «Qué puede ver el chat» changes the answer. A module's own assistant
  always knows its own module.
- Applying a card twice does it once: `~/.notevault/chat_actions.json` remembers what each card did in each vault.
- Undoing never overwrites what the person changed later: it says so and leaves everything as it is.
- Food allergies and restrictions are read with `src/core/foodRestrictions.ts`. An assistant that may talk
  about food receives them, and when Alimentación is not installed it is told that it does not know them.
- Mentor and the notes assistant keep their own conversation. They share only the header.
- The app's own window may read the clipboard («Pegar respuesta»). Web pages and community modules may not.
