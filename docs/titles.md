# Títulos

Luís's titles are what the save calls `achievements`. They are small epithets earned by caring
for the homes and the cats, or by bluffing at the UBA. They never change the game's numbers:
no bonus, no attribute, nothing to unlock. They are who Luís is, which suits a game that never
scores affection.

The code is in `frontend/src/features/games/titles/titles.ts`. It is pure, with no Phaser.

## Tracks

Each track is a line of titles. A later tier replaces the earlier one.

| Track            | Tiers (lowest first)                                          | Earned by                                |
| ---------------- | ------------------------------------------------------------- | ---------------------------------------- |
| `caixa_de_areia` | Guardião da Caixa de Areia, then Guardião das Caixas de Areia | One litter box cleaned, then both homes' |
| `louca`          | Guerreiro das tarefas domésticas                              | Washing the dishes at Luís's             |
| `impostor`       | Guerreiro de Moral Duvidosa                                   | First match won at O Impostor da UBA     |

When a title is earned, the toast says "Novo título!". A higher tier in its track says "Título
melhorado!" instead.

## In BMO's menu

**Títulos** (a medal icon) lists one row per track, headed by "x/y títulos":

- Earned rows show the title's name; the one worn is marked "(em uso)". A opens its
  description, plus the hint for the next tier if there is one. Then "Usar este título" puts it
  on, and BMO comments.
- Locked rows show "???". A gives a hint.
- "Tirar o título" takes it off.

With no title yet, BMO says the cats and the sink are waiting.

## The worn title

`player.title` in the save holds one of three things:

- `null`: never chosen. Luís wears the last title earned.
- an achievement id: the chosen title. It rises to the highest tier of its track, so the litter
  box guardian becomes the guardian of both boxes on its own.
- `'none'`: taken off. It stays off, even when new titles are earned.

The worn title shows on the title screen ("Título: ..."). Lestat, at the UBA, has a word for it
after his greeting (`LESTAT.aboutTitle` in `uba/content.ts`).

## Adding a title

1. Add the id to `ACHIEVEMENT_IDS` in `state/save.ts`.
2. Add its name, description and BMO line to `TITLES`, and its place to a track in
   `TITLE_TRACKS`, with a hint.
3. Grant it with `celebrateAchievement(id)` (home scenes) or by setting `d.achievements[id]`.
