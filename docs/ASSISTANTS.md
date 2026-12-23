# Assistants: one chat, one profile per module

The right panel is one chat for the whole app. It opens with the assistant of the module on screen,
and the name at the top is a menu to pick another one without leaving the module. Modules without an
assistant of their own get the general one, which says it does not know their data.

| Piece | File | Lives in |
|---|---|---|
| Who can answer (name, icon) and who answers now | `frontend/src/components/assistant/assistants.ts` | App |
| Panel: messages, copy and paste, history, cards | `frontend/src/components/assistant/ModuleAssistant.tsx` | App |
| Who was picked, by hand or by an action | `frontend/src/store/assistantChoice.ts` | App |
| State: streaming, saving, leaving a conversation | `frontend/src/store/moduleChat.ts` | App |
| Requests, titles, cancelling, conversations on disk | `frontend/src/api/moduleChat.ts` | Bundled in each module's backend |
| Profile: what it knows, what it may propose | the module (`NutritionCoachAssistant.tsx`, `nutritionCoach.ts`…) | Module |

Uninstalling a module takes its assistant with it. Its conversations stay in `~/.notevault/`.

## Give a module its assistant

1. Backend: `moduleChat(app, { prefix, name, untitled, dir, systemPrompt })`. Spread its `methods` in the
   module API and return its `shutdown` as `_shutdown_<module>_coach`, called from `src/api/registry.ts`.
2. Wire: add the `<prefix>_*` calls to `src/lib/bridge.ts` and create the store with `createModuleChat`.
3. Panel: write an `AssistantProfile` (intro, suggestions, badges, `parse`, `Card`) and render `ModuleAssistant`.
4. Register its name in `assistants.ts`, load it in `AssistantPanel.tsx`, and add its component to the
   module's `entries` in `tools/build-exercise-delivery.mjs`.
5. Add it to the lists of `src/api/moduleChat.test.ts` and `src/store/moduleChat.test.ts`: the shared rules
   (nothing is lost, answers never land in another conversation, copy and paste) then cover it.

## Rules

- An answer only proposes: nothing is saved until the person accepts the card.
- Food allergies and restrictions are read with `src/core/foodRestrictions.ts`. An assistant that may talk
  about food receives them, and when Alimentación is not installed it is told that it does not know them.
- Mentor and the notes assistant keep their own conversation. They share only the header.
- The app's own window may read the clipboard («Pegar respuesta»). Web pages and community modules may not.
