# Community modules

*[Leer en español](README.es.md)*

Modules made by anyone, shown in **Store → Community** once the owner of this repository approves them.

## What a module is

One HTML file with its script and styles inside, up to 1 MB. It runs isolated, in its own process: **no internet, no access to files, no libraries loaded from outside, no `eval`**. `localStorage`, WebRTC and access to inner frames are not available either: keep data with `storage.set`. Images and fonts must be inside the file as `data:`.

Start from [`ejemplo/ejemplo-1.0.0.html`](ejemplo/ejemplo-1.0.0.html).

## What it can ask of the app

`notevault.request(method, ...args)` returns a promise. If something is not allowed, it rejects with a message.

| Method | Permission | Returns |
|---|---|---|
| `storage.get` | none | Its saved data, or `null` |
| `storage.set`, `value` | none | Saves any JSON, up to 5 MB, in the open vault |
| `notes.list` | `notes:read` | `[{ path, title }]` |
| `notes.read`, `path` | `notes:read` | `{ path, title, content }` |
| `notes.create`, `title`, `content` | `notes:create` | `{ path }`. Never replaces a note; up to 20 per minute |

Ask only for what you use: the person accepts each permission before installing.

## Propose a module

1. Add `community-modules/<id>/<id>-<version>.html`. The id has 3 to 40 characters: lowercase letters, digits and hyphens.
2. Add its entry to `modules` in `catalog.json`:

   ```json
   {
     "id": "mis-ideas",
     "name": "Mis ideas",
     "description": "What it does, in one or two sentences.",
     "author": "Your name",
     "version": "1.0.0",
     "permissions": ["notes:create"],
     "file": "mis-ideas/mis-ideas-1.0.0.html",
     "byteLength": 2048,
     "sha256": "…"
   }
   ```

   `wc -c <file>` gives the size and `sha256sum <file>` the hash. Do not add other fields.
3. Check it with `cd frontend && npx vitest run src/api/communityModules.test.ts`.
4. Open a pull request.

For a new version add a **new file** and change the entry. Never edit a published file: the app would refuse it. An update installs by itself, unless it asks for a new permission.

## Reviewing (maintainers)

Merging into `main` publishes the module. Before that, check that:

- the code can be read: nothing minified, encoded or hidden;
- it does what the description says, and uses every permission it asks for;
- it does not imitate NoteVault or ask for passwords.

To withdraw a version, remove its entry and add its `sha256` to `blocked`. Installed copies stop opening the next time each person opens the Store with a connection. Their data stays in the vault.
