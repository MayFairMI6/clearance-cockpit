# Changelog

One entry per pull request, so each line leads to its code, reasoning and tests. The first version was built in one working session on 28 December 2026 and then split by feature for review, so the pull requests follow dependency order, not the order in which things were written.

## [Unreleased]

### Added

- Heathrow and Gatwick, now the main part of the browser version: approach and landing, take-off queue, and a tower view, each with moving traffic and a tower that spaces it ([#10](https://github.com/MayFairMI6/clearance-cockpit/pull/10))
- Flaps, wheels, ground roll, landing beam, go-around and rejected take-off, by autopilot or by hand ([#10](https://github.com/MayFairMI6/clearance-cockpit/pull/10))
- Airport runs have their own results and CSV, separate from the cruise study ([#10](https://github.com/MayFairMI6/clearance-cockpit/pull/10))
- The `unity` folder is now a complete Unity project with a ready scene, so nothing needs copying or setting up ([#9](https://github.com/MayFairMI6/clearance-cockpit/pull/9))

### Fixed in the airports

- After watching from the tower, the autopilot button stayed hidden in the cruise study ([#11](https://github.com/MayFairMI6/clearance-cockpit/pull/11))

### Fixed in the first Unity run

- The start menu was cut off in small windows, and the buttons covered the bottom of the displays ([#9](https://github.com/MayFairMI6/clearance-cockpit/pull/9))
- Small text on the displays lost strokes and was hard to read ([#9](https://github.com/MayFairMI6/clearance-cockpit/pull/9))

### Fixed

Found by the automated code review of #4, #5 and #6 ([#8](https://github.com/MayFairMI6/clearance-cockpit/pull/8))

- Unity: a run that lost BlueBird part way could still be saved as if it were complete. It now stops and saves nothing.
- Unity: on a slow or paused computer, other traffic ran ahead of your aircraft. The cockpit's clock now drives the airspace. The bridge needs the new `t` field in `/ownship`, so update both together.
- Browser: after "unable", the flight trace kept showing the refused clearance. It now goes back to the previous one. **Traces from runs that used "unable" before this fix are wrong in the `cleared_` columns.**
- Scenery builder: it failed on a computer that had never run it, because its download folder did not exist.

## [0.1.0] - 2026-12-28

### Added

- Flight model, conventional autopilot, assistant trial with early and late timing, and recorded BlueBird traffic ([#1](https://github.com/MayFairMI6/clearance-cockpit/pull/1))
- Reactive air traffic controller that checks compliance, avoids traffic and answers requests ([#2](https://github.com/MayFairMI6/clearance-cockpit/pull/2))
- Neural autopilot with training, export and a 300-flight comparison ([#3](https://github.com/MayFairMI6/clearance-cockpit/pull/3))
- Satellite ground, night lights and named cities, with the script that builds them ([#4](https://github.com/MayFairMI6/clearance-cockpit/pull/4))
- Browser cockpit, study runs, AI pilot supervision, and results with a once-a-second flight trace ([#5](https://github.com/MayFairMI6/clearance-cockpit/pull/5))
- Unity version, live BlueBird bridge, and tests that C# and JavaScript agree ([#6](https://github.com/MayFairMI6/clearance-cockpit/pull/6))
- README, licence notes and known gaps ([#7](https://github.com/MayFairMI6/clearance-cockpit/pull/7))

### Corrected while building

These came up in testing. They are listed because they show where the logic is delicate.

- The misheard call always came fifth, so people could learn to expect it. It now moves between clearance sets.
- 290 kt at FL370 meant Mach 0.88. There is now a Mach 0.80 limit, and the controller asks for lower speeds at high level.
- The controller was slow to notice an aircraft flying through its cleared level. It now checks for that directly.
- A pilot's request for another level could wrongly lower the planned exit level. It no longer does.
- The controller wavered between headings and could speak too late to be answered. It now waits between calls and is silent for the last 25 seconds.
- Just fly mode stopped at FL100. It now goes down to 1,000 ft. Study runs keep the FL100 floor so that they stay comparable.

### Known gaps

- The Unity version has been run in the editor on one Mac only. It has not been built as a separate app, and the AI pilot mode has not been watched in Unity.
- In Unity, the sunset sky looks greenish and the night lights are dimmer than in the browser.
- The two autopilots fly to different limits, so their times are not a fair comparison.
- The neural autopilot is untested outside about FL200 to FL385.
- Assistant delays and the mishearing rate are design choices that no pilot study has checked.
- The browser page itself has no automated test.
- Unity's flight trace has no `cleared_` columns, unlike the browser's.
- No wind or weather.
- The airports are not in Unity.
- Airport spacing, speeds and radio wording are simplified and have not been checked by a controller or pilot.
- Not every airport building is included, and Heathrow's control tower position is approximate.
