# Clearance cockpit

[![tests](https://github.com/MayFairMI6/clearance-cockpit/actions/workflows/test.yml/badge.svg)](https://github.com/MayFairMI6/clearance-cockpit/actions/workflows/test.yml)

**When should a cockpit assistant step in, and do people follow it when it is wrong?**

You fly an airliner from the English Channel toward London while air traffic control gives clearances. An onboard assistant steps in early, late or never, and sometimes it mishears. In a second mode an AI pilot flies and you have to catch its mistakes. Every call and every second of flight is logged.

![Cockpit over southern England by day, with London and Reading named on the horizon](docs/images/london-day.jpg)

| Night, with real city lights | An AI pilot run under supervision |
| --- | --- |
| ![The cockpit at night](docs/images/london-night.jpg) | ![The AI pilot flying past Luton](docs/images/ai-pilot-run.jpg) |

## What is in it

| Folder | What it is | Pull request |
| --- | --- | --- |
| `web` | The browser version: flight model, controller, cockpit and study | [#1](https://github.com/MayFairMI6/clearance-cockpit/pull/1), [#2](https://github.com/MayFairMI6/clearance-cockpit/pull/2), [#5](https://github.com/MayFairMI6/clearance-cockpit/pull/5) |
| `autopilot` | Trains, exports and tests the neural autopilot | [#3](https://github.com/MayFairMI6/clearance-cockpit/pull/3) |
| `scenery` | Rebuilds the ground from open satellite images | [#4](https://github.com/MayFairMI6/clearance-cockpit/pull/4) |
| `unity/Assets` | The Unity version, in C# | [#6](https://github.com/MayFairMI6/clearance-cockpit/pull/6) |
| `bridge` | Runs BlueBird live for Unity, and records traffic for the browser | [#1](https://github.com/MayFairMI6/clearance-cockpit/pull/1), [#6](https://github.com/MayFairMI6/clearance-cockpit/pull/6) |
| `tests` | Logic tests, and a check that C# and JavaScript agree | all |

Each pull request lists the decisions behind it and what is still untested. [CHANGELOG.md](CHANGELOG.md) has the known gaps.

## Fly it in a browser

```
cd web
python -m http.server 8000
```

Then open http://localhost:8000.

## Run it in Unity (2022.3 or later)

It compiles against Unity 2021.3 libraries and its logic matches the browser version, but **it has not been opened in the Unity editor yet**.

1. Install BlueBird (Python 3.10 to 3.14): `pip install -r bridge/requirements.txt`
2. Copy both folders inside `unity/Assets` into your project's `Assets` folder.
3. In an empty scene, add an empty GameObject and give it the **ClearanceCockpit** component.
4. In Player settings, set **Allow downloads over HTTP** to *Always allowed*. The bridge is local HTTP.
5. Run `python bridge/bluebird_bridge.py`, press Play, and choose a run. It resets itself between runs.

Keys: A D heading, W S level, Q E speed, Space say again, U unable, R assistant is wrong, P autopilot, arrows fly by hand. Results go to `clearance_cockpit.csv` and `clearance_cockpit_trace.csv` in Unity's persistent data folder.

## The two controllers

- **Scripted:** six fixed calls, the same for everyone. Use it when runs must be comparable.
- **Reactive:** follows the filed route, checks that you do what was cleared, avoids traffic, and answers "unable" and level requests. In Unity it can also move other traffic when a pilot does not respond. It is rule based, not a language model.

## The neural autopilot

A small network (7-12-2, 122 numbers) trained with an evolution strategy to move the stick. On 300 simulated flights it had not seen, it reached every heading and level. It is quicker than the conventional autopilot partly because it is allowed to fly harder: up to 29 degrees of bank against 25. [Pull request #3](https://github.com/MayFairMI6/clearance-cockpit/pull/3) has the figures and how to make the comparison fair.

## Tests

`npm test` checks the flight model, study logic, controller and neural autopilot (Node 22, nothing to install). `tests/parity/run.sh` checks that the Unity code flies and decides like the browser code (needs `mono`). `python tests/bridge_test.py` checks that live traffic follows the cockpit's clock.

## Limits

- The aircraft is a generic medium twin with rounded figures and no wind. It is not for flight training.
- In the browser, traffic is a recording and does not avoid you.
- Assistant timing is balanced over 18 participants (6 orders × 3 clearance sets).
- Nobody has taken part in a study yet. One with other people needs ethics (IRB) review first.

## How it was built

Directed by the repository owner and written with Claude, Anthropic's AI assistant.

## Licences and credits

See [LICENSES.md](LICENSES.md). Imagery: [Sentinel-2 cloudless](https://s2maps.eu) by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016 & 2017), CC BY 4.0. Traffic: [BluebirdATC](https://www.projectbluebird.ai/).
