# Tetris War

Unofficial fan project. Not affiliated with or endorsed by The Tetris Company. Tetris is its trademark.

A falling-block game in the spirit of the old Facebook-era versus games. All art, characters, music and sound are original and generated in code. No installs beyond Node.js, and no build step.

## Play

```powershell
node tools/serve.js
```

Then open http://localhost:5173. Classic, VS CPU and two-player also work by opening `index.html` directly.

## Modes

- **Classic:** endless. Pieces fall faster every 10 lines (1 second per row at level 1, near instant by level 20).
- **VS:** the first K.O. wins. If both survive 2 minutes, most lines sent wins. Speeds up every 20 seconds.
  - **VS CPU:** six rivals, ranks, stars, coins and boosts.
  - **2 Players:** one keyboard.
  - **Online:** one player creates a room, the other joins with the 4-letter code.

## Online with a friend

Not available on the GitHub Pages version, which has no server. Run the game from the code instead.

On the host computer:

```powershell
node tools/serve.js --lan
```

The host opens http://localhost:5173. The friend, on the same network, opens the address the server prints. Windows may ask to allow Node through the firewall (private networks is enough).

This covers a shared network only. Playing across the internet needs a VPN such as Tailscale, or hosting the server somewhere both players can reach. Matches trust each player's own computer, so play with people you know.

## Keys

| Action | Solo, CPU, online | Player 1 | Player 2 |
|---|---|---|---|
| Move | ← → | A D | ← → |
| Soft drop | ↓ | S | ↓ |
| Hard drop | Space | Space | Enter |
| Rotate | ↑ or X | W | ↑ |
| Counter-rotate | Z or Ctrl | Q | , |
| Hold | C or Shift | E or left Shift | . or right Shift |
| Menu / pause | Esc or P | Esc or P | Esc or P |

Some keyboards can't register many keys at once, which can show up in two-player.

## Tests

```powershell
node --test tests/engine.test.js
```
