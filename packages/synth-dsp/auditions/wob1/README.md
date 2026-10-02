# wob1: the Vowel effect on a bass (task A15)

Made by `node --import tsx packages/synth-dsp/scripts/audition-wob1.ts` through the real engine (Lite Synth saw bass, a little tanh drive added in the script because the Lite Synth has none) and then the Vowel module. 140 BPM, mono, 16 bit, 48 kHz, one gain for the whole set. WAV files are not in git (see `.gitignore`). `formant-check.txt` is the measurement (noise in, spectrum peak against the table).

The line (files q0 to q4): two bars of 1/8 and 1/16 notes between E1 and E2 (28, 28, 40, 28, 31, 28, 28, 35, 33, 28 ...), the syllables wow, yo, yaw, wo in turn. A shape would write f1 and f2 every 128 frames; the script does the same along the paths below. Defaults unless the file says otherwise: bass table, fast start, glide in octaves, Bite 35 %, Mouth 1.

W = oo (u), Y = ee (i). wow = oo, oh, oo. yo = ee, oh. yaw = ee, ah, oo. wo = oo, oh.

| Question | Files | Listen for |
|---|---|---|
| 0 | `q0-dry-bass-no-vowel.wav` | The bass alone, for reference |
| 1 Bass table or tenor table | `q1-bass-table.wav`, `q1-tenor-table.wav` | The tenor rows sit a little higher (a 650/1080, i 290/1870): brighter and thinner, against the bass rows' darker mouth |
| 2 How the syllable moves in time | `q2-fast-start-vowel-stretches.wav`, `q2-whole-syllable-scaled-to-step.wav` | Fast: the first letter is a 25 ms leg into the vowel, which then holds (and the last letter is a 25 ms leg at the end). Scaled: the letters are spread evenly over the note, so a 1/16 note's "w" is as long as its "o" |
| 3 Glide in Hz or in pitch | `q3-glide-in-Hz.wav`, `q3-glide-in-octaves.wav` | In Hz the f2 leg spends most of its time near the upper end (a straight line from 1870 to 800 is fast at first in pitch terms); in octaves the leg is even to the ear |
| 4 Bite and Mouth | `q4-bite-20.wav`, `q4-bite-40.wav`, `q4-bite-70.wav`, `q4-mouth-0.7.wav`, `q4-mouth-1.wav`, `q4-mouth-1.4.wav` | Bite 20 % is a colour, 40 % a vowel, 70 % a clear and a little nasal vowel; Mouth 0.7 is a small mouth (all formants down, darker), 1.4 a big bright one |
| 5 The user's pattern | `q5-user-pattern-wow-yo-yaw-wo.wav`, `q5-user-pattern-dry.wav` | 6 x 1/8 "wow" on E1, 4 x 1/16 "yo", 2 x 1/16 "yaw" a tone up (F#1), 2 x 1/16 "wo" a tone down (D1), played twice |
