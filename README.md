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
- **VS:** the first K.O. wins. If both survive 2 minutes, most lines sent wins. Starts at about twice Classic's opening speed and speeds up every 20 seconds, from roughly 0.47 to 0.09 seconds per row.
  - **VS CPU:** six rivals, ranks, stars, coins and boosts.
  - **2 Players:** one keyboard.
  - **Online:** one player creates a room, the other joins with the 4-letter code.

## Online with a friend

Both players open the game page. One picks VS, then Online, then Create room, and sends the 4-letter code to the other.

The two browsers connect directly (WebRTC). The free public [PeerJS](https://peerjs.com) service introduces them, and the PeerJS library loads from jsDelivr when you first go online. Some strict school or work networks block this kind of connection. Each player can see the other's IP address and matches trust each player's own computer, so play with people you know.

## Avatars

On the Online screen, pick how you look to your rival: Classic, Scottish Fold, Orange Tabby, British Shorthair or White Siamese.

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
