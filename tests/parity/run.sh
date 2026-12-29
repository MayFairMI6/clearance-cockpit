#!/bin/sh
# Checks that the Unity C# code flies and decides exactly like the browser code. Needs node and mono.
set -e; cd "$(dirname "$0")/../.."; U=unity/Assets/ClearanceCockpit; T=$(mktemp -d)
mcs -r:System.Core.dll -out:$T/f.exe tests/parity/FlightParity.cs $U/FlightModel.cs $U/NeuralPilot.cs; mono $T/f.exe > $T/a; node tests/parity/flight.js > $T/b; diff $T/a $T/b; echo "flight paths: identical to 4 decimals"
node tests/parity/controller-log.js; mcs -r:System.Core.dll -out:$T/c.exe tests/parity/ControllerParity.cs $U/ReactiveController.cs $U/FlightModel.cs $U/NeuralPilot.cs; mono $T/c.exe; rm -f tests/parity/cp.txt
