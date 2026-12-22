# My TV's Home Screen, Rebuilt as a Clock, a Mountain and Six Koi

<p align="center"><img src="docs/img/hero.gif" width="720" alt="A big clock standing behind a mountain peak. The photo melts into sand dunes, then the clock sinks into the dark and koi swim out around it"></p>

The home screen that came with my LG TV is rows of cards I never open. So I made my own: one big
clock, one photo, one row of apps. Leave it alone for three minutes and the clock sinks into the
dark, and six koi made of tiny keyboard keys swim out around it.

It's a real app that lives on the TV and looks after itself, no computer needed. Plain JavaScript,
no framework, no npm packages. The hard part wasn't drawing it. It was getting a slow little TV chip
to move it smoothly.

<!-- full video goes here: drag a video of the TV into this spot in GitHub's editor -->

---

## How it works

### The clock stands behind the mountain
The app looks down every column of the photo for the spot where the sky ends, then cuts the land out
along that line. Photo at the back, clock in the middle, land in front. The clock moves up or down for
each photo, so a peak can bite into the numbers but you can always read the time.

![fig. 01](docs/img/01-layers.png)
code: [`home/horizon.js`](home/horizon.js), [`home/photos.js`](home/photos.js)

### It follows the sun
Every photo is marked day, golden or night. The app works out sunrise and sunset from the date, so
bright skies show at noon and auroras after dark. A new one melts in every five minutes, in a
different order each day.

code: [`home/sun.js`](home/sun.js), [`home/sets.js`](home/sets.js)

### Never start at zero
Opening it used to take about 8 seconds of black. I blamed the photos, then the code, then the TV.
It was one number. The page faded in from `opacity: 0`, and a TV that thinks a page has drawn
nothing only gives it about one frame a second. Starting at `0.003` looks exactly the same to you
and completely different to the TV.

![fig. 02](docs/img/02-opening.png)
code: [`home/home.css`](home/home.css)

### The missing sixth frame
Everything that moved had a tiny stutter, whatever I did to the code. Turns out an HDMI box can
leave the TV running at 50 pictures a second while the app draws 60, so every sixth one gets thrown
away. The fix is kinda silly: play a tiny 60 fps clip behind the page and the TV switches itself back.

![fig. 03](docs/img/03-every-sixth.png)
code: [`home/app.js`](home/app.js)

### Do the painting before the show
The first photo change froze for almost half a second, because the TV was redoing the tint, the dimming
and the cut-out on every frame. Now each photo is painted once, out of sight. During the change the
TV only has to fade and slide.

![fig. 04](docs/img/04-dissolve.png)
code: [`home/photos.js`](home/photos.js)

### Koi made of keys
Each fish is a grid of little keycaps. Working out where every key goes takes the TV about 25 ms,
way too slow to do between two frames, so a second thread does the maths and the graphics chip draws all
the keys in one go (about half a millisecond). They gather around the clock, and when you press a
button every key drops off the screen.

code: [`home/koi-core.js`](home/koi-core.js), [`home/pond.js`](home/pond.js), [`home/fall.js`](home/fall.js)

### A caretaker that lives in the TV
The TV closes my app every time you open another one, and it won't open it at switch-on either. So a
small program runs quietly on the TV and puts things back.

![fig. 05](docs/img/05-caretaker.png)
code: [`src/caretaker.mjs`](src/caretaker.mjs)

### Three buttons and a glow

| | |
|---|---|
| <img src="docs/img/control-centre.gif" width="400" alt="Moving between Film, Screen off and Settings; the whole room behind changes with each"> | <img src="docs/img/row.gif" width="400" alt="A soft rim of light gliding along the row of apps"> |
| The control centre. Each button shows you what it will do to the picture before you press it. | The light around the app you're on takes its colour from that app. |

code: [`home/aura.js`](home/aura.js)

---

## Try it

You don't need the TV. On a Mac with [Node.js](https://nodejs.org) 22 or newer:

```bash
git clone https://github.com/tkalls/blacbox.git
cd blacbox
npm run demo
```

Then open `http://localhost:8800/?idle=10`. Arrow keys move, Enter picks, and the koi come after 10
seconds of nothing. Your own photos go in `wallpapers/`, with a line each in `wallpapers/sets.json`.

<details>
<summary>Putting it on an LG TV</summary>

You need LG's tools (`npm install -g @webos-tools/cli`), Developer Mode on the TV, and the TV added to
them under the name `tv`.

```bash
mkdir -p ~/.config/blacbox
cp config.example.json ~/.config/blacbox/config.json   # then put your TV's address in it
node bin/tv.mjs pair                                   # someone presses OK on the TV
npm run tv:install
```

- Set `look.lat` and `look.lon` in `home/settings.json` for your own sunrise and weather. They're set to
  Greenwich here.
- `npm run tv:install` won't open the app while Netflix, YouTube or anything else is playing.
- `node bin/wifi-setup.mjs` adds a QR code so guests can join your Wi-Fi. It stays on your machine.
- The finished `.ipk` holds your TV's pairing key, so don't share it.
- I've only run it on one TV (below).

</details>

## The parts

| | |
|---|---|
| TV | 2026 LG NU85, webOS 26. Four slow cores, about 150 MB of memory to spare, and JavaScript runs about 7.5x slower than on my laptop. |
| remote | the one that came with it |
| computer | a Mac, only to build and install |
| software | plain JavaScript, CSS and a little WebGL |

## What's in here

```
home/        the TV app, plus its build and the browser demo
home/service/ and src/caretaker.mjs   the caretaker that runs on the TV
src/ bin/    talking to the TV from a computer: pairing, screenshots, opening apps
wallpapers/  four photos to start with
test/        npm test
docs/        BUILD-LOG.md (what I tried and measured), img/ (the figures),
             make_figures.mjs (redraws them)
```

The recordings up top are from the browser demo, which runs the same code. The numbers in the figures
are all from the real TV.

## Things I learned

The laptop lies. The first animated sky ran fine on my Mac and 14x slower on the TV. After that, nothing
counted until I'd measured it on the TV itself.

Moving a cost isn't removing it. I moved the 60 fps clip to a quiet moment and was pretty pleased, until I
measured someone pressing a button during that moment: half the frames were late. Now the clip
quits the second you touch the remote.

"OK" doesn't mean done. The TV has a scheduler that happily accepts wake-up jobs. It never ran a single one.

Test the boring real case. Switching off and on again worked great, because I only ever waited 30
seconds. After two minutes the TV falls into a deeper sleep, and waking from that was a whole different
problem.

## Next

- Waking from deep sleep is still slow. The last one I timed took 17 seconds.
- The control centre drops a few frames as it opens.
- LG's own home flashes up for a moment before mine. Without hacking the TV I can't stop that.
- A small "now playing" pill for music.

## Credits

Photos: [Cristina Gottardi](https://unsplash.com/photos/CSpjU6hYo_0) (mountain) and
[Wolfgang Hasselmann](https://unsplash.com/photos/pVr6wvUneMk) (dunes) on Unsplash; Mount Sharp on Mars by
NASA/JPL-Caltech/MSSS (PIA16769, cropped); aurora from the Space Station by NASA (ISS067-E-269019). The koi are inspired
by "Keycap ASCII Fish" by Kailash (recent.design). Weather from [Open-Meteo](https://open-meteo.com). Fonts in the figures: Space
Grotesk and JetBrains Mono (SIL Open Font License). App logos in the recordings belong to their owners and
aren't in this repo; the app reads them from your own TV.
