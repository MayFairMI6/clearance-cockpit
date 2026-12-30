# Clearance cockpit

[![tests](https://github.com/MayFairMI6/clearance-cockpit/actions/workflows/test.yml/badge.svg)](https://github.com/MayFairMI6/clearance-cockpit/actions/workflows/test.yml)

**When should a cockpit assistant step in, and do people follow it when it is wrong?**

Land at Heathrow or Gatwick in a line of arrivals, or wait your turn in the take-off queue, while the tower gives clearances. An onboard assistant repeats what it heard, early, late or never, and sometimes it mishears: "line up and wait" becomes "cleared for take-off". Every call, and what you did about it, is logged.

A second part is a cruise study: you fly from the English Channel toward London, or supervise an AI pilot and catch its mistakes.

![On short final to runway 27L at Heathrow](docs/images/heathrow-final.jpg)

| Number two in the queue at Heathrow | Gatwick from the tower |
| --- | --- |
| ![Waiting behind another aircraft](docs/images/heathrow-queue.jpg) | ![Aircraft queueing for runway 26L](docs/images/gatwick-tower.jpg) |

## The two airports

| | Heathrow | Gatwick |
| --- | --- | --- |
| Runways | Lands on 27L, departs from 27R | Lands and departs on 26L |
| What that means for you | The two streams do not wait for each other | Each departure needs a gap between landings, so you get calls like "behind the landing Airbus, line up and wait, behind" |

Each has three scenarios: **approach and landing** (autopilot or by hand), **take-off queue**, and **watch from the tower**. A run can be routine, have a blocked runway (go around, or stop during take-off), or have an assistant that mishears. If you enter Gatwick's runway without clearance, the aircraft about to land has to go around.

Runways, taxiways, holding points, stands and the main terminals are in their real places. Traffic, callsigns and radio calls are made up.

## The cruise study

![Cockpit over southern England by day, with London and Reading named on the horizon](docs/images/london-day.jpg)

| Night, with real city lights | An AI pilot run under supervision |
| --- | --- |
| ![The cockpit at night](docs/images/london-night.jpg) | ![The AI pilot flying past Luton](docs/images/ai-pilot-run.jpg) |

## What is in it

| Folder | What it is | Pull request |
| --- | --- | --- |
| `web` | The browser version: flight model, controller, cockpit and study | [#1](https://github.com/MayFairMI6/clearance-cockpit/pull/1), [#2](https://github.com/MayFairMI6/clearance-cockpit/pull/2), [#5](https://github.com/MayFairMI6/clearance-cockpit/pull/5) |
| `autopilot` | Trains, exports and tests the neural autopilot | [#3](https://github.com/MayFairMI6/clearance-cockpit/pull/3) |
| `scenery` | Rebuilds the ground from open satellite images, and the airports from OpenStreetMap | [#4](https://github.com/MayFairMI6/clearance-cockpit/pull/4) |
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

## Run it in Unity 6

Tested in Unity 6000.2.2f1 on a Mac. The scripts also compile against Unity 2021.3, but have not been run there.

1. Install BlueBird (Python 3.10 to 3.14): `pip install -r bridge/requirements.txt`
2. In Unity Hub, choose **Add project from disk** and pick the `unity` folder.
3. Open the scene `Assets/ClearanceCockpit/Cockpit`.
4. Run `python bridge/bluebird_bridge.py`, press Play, and choose a run. It resets itself between runs.

![The Unity cockpit with the assistant's alert showing](docs/images/unity-cockpit.jpg)

Keys: A D heading, W S level, Q E speed, Space say again, U unable, R assistant is wrong, P autopilot, arrows fly by hand. Results go to `clearance_cockpit.csv` and `clearance_cockpit_trace.csv` in Unity's persistent data folder.

## The two controllers

- **Scripted:** six fixed calls, the same for everyone. Use it when runs must be comparable.
- **Reactive:** follows the filed route, checks that you do what was cleared, avoids traffic, and answers "unable" and level requests. In Unity it can also move other traffic when a pilot does not respond. It is rule based, not a language model.

## The neural autopilot

A small network (7-12-2, 122 numbers) trained with an evolution strategy to move the stick. On 300 simulated flights it had not seen, it reached every heading and level. It is quicker than the conventional autopilot partly because it is allowed to fly harder: up to 29 degrees of bank against 25. [Pull request #3](https://github.com/MayFairMI6/clearance-cockpit/pull/3) has the figures and how to make the comparison fair.

## Tests

`npm test` checks the airports (landings, queues, go-arounds, rejected take-offs, and an hour of traffic with no two aircraft touching), the flight model, study logic, controller and neural autopilot (Node 22, nothing to install). `tests/parity/run.sh` checks that the Unity code flies and decides like the browser code (needs `mono`). `python tests/bridge_test.py` checks that live traffic follows the cockpit's clock.

## Limits

- The aircraft is a generic medium twin with rounded figures and no wind. It is not for flight training.
- The airports are in the browser version only. Unity still has just the cruise study.
- Airports run in one direction (westerly) with no wind. Spacing between aircraft is simplified, and no controller or pilot has checked the procedures.
- In the cruise study, browser traffic is a recording and does not avoid you.
- Assistant timing is balanced over 18 participants (6 orders × 3 clearance sets).
- Nobody has taken part in a study yet. One with other people needs ethics (IRB) review first.


## Licences and credits

See [LICENSES.md](LICENSES.md). Imagery: [Sentinel-2 cloudless](https://s2maps.eu) by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016 & 2017), CC BY 4.0. Airports: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. Traffic: [BluebirdATC](https://www.projectbluebird.ai/).
