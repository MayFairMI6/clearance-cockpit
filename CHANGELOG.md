# Changelog

One entry per pull request, so each line leads to its code, reasoning and tests. The first version was built in one working session on 28 December 2026 and then split by feature for review, so the pull requests follow dependency order, not the order in which things were written.

## [Unreleased]

Nothing yet.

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

- The Unity version has not been opened in the Unity editor.
- The two autopilots fly to different limits, so their times are not a fair comparison.
- The neural autopilot is untested outside about FL200 to FL385.
- Assistant delays and the mishearing rate are design choices that no pilot study has checked.
- The browser page itself has no automated test.
- No wind, weather, take-off or landing.
