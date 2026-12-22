# Build log

What I tried, what I measured, and what I got wrong. Every number is from the TV, not the laptop, unless it says so.
A frame is "late" when the TV misses its turn to show it. At 60 pictures a second a turn is 17 ms.

---

## 1. What the TV can do

| | |
|---|---|
| Processor | 4 cores; JavaScript about 7.5x slower than an M4 laptop |
| Memory | 1.2 GB, about 130 to 150 MB free |
| Fill one 1920x1080 layer on the graphics chip | about 1 ms |
| Blur, 9 samples / 49 samples | 1.6 ms / 7.2 ms |
| Fill one full-screen 2D canvas | 10 ms |

So: move and fade things, never blur or mask them live, and time every layer on the TV before keeping it.

## 2. First version: a living sky

A dithered sky that changed with the sun, with koi on top. 7 ms a frame on the laptop, 100 ms on the TV.
Making it coarser helped, but photos looked better anyway, so photos won.

## 3. Koi

- Fish drawn as keycaps: 50 ms a frame. Saving each finished keycap only got it to 43 ms, because the slow part was
  the maths and not the drawing. Skipping body parts too far away to touch a key got it to 27 ms.
- Moved the maths to a second thread, so nothing on the page waits for it.
- Drawing from that second thread as well: the TV hung twice within a minute. I never proved why. The page draws them now, in one
  call, in about 0.5 ms.

## 4. Photos changing

| | late frames | longest freeze |
|---|---|---|
| Tint, dimming and cut-out redone live | 46 of 156 | 433 ms |
| Painted once, out of sight | 2 of 174 | 67 ms |

The clock had its own problem. The old one and the new one both glided to the new spot, but a leftover slide in the style sheet
pulled them apart, so for the first third of a second there were two clocks. I only saw it while making the GIF for the README.

## 5. The stutter that wasn't in the code

Gaps between frames read 17, 17, 17, 17, 33, over and over. That pattern is a 60-a-second app on a 50-a-second screen. An HDMI
box had left the TV at 50.

- Playing a 60 fps clip full screen behind the page moves the TV to 60.
- Starting it right after opening held the page up for 0.2 to 1 s.
- Waiting for four quiet seconds fixed that, but a button pressed during the clip gave 53 late frames of 103.
- Dropping the clip at the first press: 10 of 136.

## 6. Eight seconds of black

The TV closes the app whenever another one opens, so every trip back to the home screen is a cold start. It took 7.7 to 8.3 s.

1. Blamed the black cover. Tried with and without it: no difference.
2. Blamed the photo code. Partly true: it waited for frames that a hidden page never gets.
3. Made a 7 MB copy of the app that installs in 35 s instead of 4 minutes, and removed things one at a time.

It was `opacity: 0`. The TV holds back a page that has drawn nothing and gives it about one frame a second. With the page starting at
`0.003` and the first photo made without waiting for frames: 1.8, 2.1 and 4.7 s.

## 7. The caretaker

- LG doesn't let an app like this open itself at switch-on, so a small service inside the app does it.
- It gets refused if it calls the TV's own address `127.0.0.1`. It has to use the TV's address on the network.
- The TV's scheduler accepts jobs and never runs them, so the caretaker keeps its own time.
- After a switch-on it still believed the home screen was in front from before. It now forgets everything when the TV goes off.
- After 80 s off, the home screen is in front about 6 s after the TV answers. From deep sleep, which starts two minutes after
  switching off, the last run took 17.3 s.
- Once the TV got stuck waiting for its screensaver and ignored the off button. The caretaker now answers that question every
  time, and frees the TV if it ever gets stuck again.

## 8. Still rough

- The control centre: 20 late frames of 189 in the last run, 9 and 15 in earlier ones.
- One half-second hitch as the koi first appear.
- LG's home shows for a moment before this one.
