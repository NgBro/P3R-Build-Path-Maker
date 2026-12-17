# P3R Fusion Planner

Pick a Persona 3 Reload persona and up to 8 skills; get the exact fusion path, which skills to pass down at each step, and the skill cards you need.

## Use it

Double-click `index.html`. No install or server needed. Builds are saved in the browser and in the URL (`index.html#Thor/Ziodyne,Elec Amp,...`), so you can bookmark them.

- **Persona**: type a name.
- **Skills**: click the persona's own skills, or search the list. Each skill shows whether this persona learns it, can inherit it, needs a card, or can't get it at all.
- **Plan**: up to 6 alternative routes, each with numbered fusion steps, the skills to pass down, the levels to grind, and the cards to use.
  - Tick **I have it** on a card and the plan will use it freely.
- **Settings**:
  - your level
  - card preference
  - search depth
  - skills passed down per fusion
  - which social-link, request and DLC personas you've unlocked

## Rules the planner uses

- **Normal fusion.** The result level is ⌊(a+b)/2⌋+1, and the result is the next persona up in the result arcana. Same-arcana fusions search downward. Neither ingredient can be the result. Special-fusion personas only come from their special recipe.
- **Inheritance.** A skill passes down only if the result's affinity allows that element. Unique skills (rank 0) never pass down.
- **Skill cards.** Cards ignore affinity. They come from Shuffle Time sword cards and compendium rewards. Mutation-only skills have no card.
- **Skill mutation.** Almighty Amp and Magic Mastery only come from a random mutation during fusion. They show as **Mutation only**, and the plan marks the final fusion as the place to hope for one. Almighty Amp can be passed down: if one of your personas already has it, name that persona in the plan, and the route will use it as-is (it never re-fuses that persona). Magic Mastery can't be passed down.
- **Skills passed down per fusion.** 4 for a normal fusion, 5 for a 3+-persona special fusion, 8 for Orpheus Telos. These counts are community-sourced, so change them in Settings if your fusion screen shows different numbers.
- **One copy of each persona.** Your stock holds one of each persona at a time. Routes that would need two at once are flagged and ranked lower.

## Files

| Path | What |
| --- | --- |
| `index.html`, `css/`, `js/app.js` | The app |
| `js/engine.js` | Fusion rules and the planner (runs in the browser and in Node) |
| `js/data.js` | Generated game data. Don't edit it by hand. |
| `raw/` | Source data from [megaten-fusion-tool](https://github.com/aqiu384/megaten-fusion-tool) (public domain) |
| `tools/build-data.js` | Rebuilds `js/data.js` from `raw/`: `node tools/build-data.js` |
| `tools/test-engine.js` | Engine checks: `node tools/test-engine.js` |
