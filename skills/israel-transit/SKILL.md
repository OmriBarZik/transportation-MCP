---
name: israel-transit
description: Answer questions about Israeli buses, trains and light rail with the israel-transit MCP tools (live arrivals, timetables, lines and stops). Use it when someone asks when a bus or train comes, how to get somewhere by public transport in Israel, or which lines serve a stop.
---

# Israeli public transport with the israel-transit tools

The tools give live and planned data from the Ministry of Transport feeds. They don't plan routes. When a rider needs a trip, you plan it, and the tools give you the facts for each part of it.

## Find the stop first

- A rider usually names a place, not a stop code. Call `search_stops` with the name (Hebrew or English), and add the city when it's known. The stop code is the 5-digit number on the stop sign.
- When several stops fit, pick by street and direction, or ask the rider which one they mean.

## When does it come

- "When does the bus come" means live data: call `get_stop_arrivals` with `stop_code`, and `line` when the rider named one.
- A future day or time means the timetable: call `get_stop_schedule` with `date` and `from_time` (Israel time).
- "What leaves near me" is one call: `get_nearby_departures` with the rider's coordinates, or a place's from `search_stops`. Each line comes with its nearest stop. Say which stop, and don't suggest one that leaves before the rider can walk there.
- "Does anything from here go to X, and when do I get there?" is one call. Use `get_stop_arrivals` or `get_stop_schedule` at the boarding stop with `to_stop` set to X's code. Each result gives `arrives_at_to_stop` and `ride_minutes`. Don't call `get_line_stops` once per line for this.

## Follow one trip

"Where is the 07:42 train", "how late is my bus" and "when does it get to Haifa" are about one run of a line. Call `get_trip` with the `line_ref`, and the run's planned `time` with the `stop_code` it's at, as `get_stop_arrivals` or `get_stop_schedule` listed them. Without a time you get the run under way now, or the next one.

- `expected` is there only when the vehicle reported in the last 10 minutes. Without it, give `planned` and say it's the timetable.
- `last_seen` says where the vehicle was, how late it was there and how old that is. Say the age: "it was at Binyamina 6 minutes ago".
- A train's number is its line number, and it usually runs once a day, so its `line_ref` is enough.

## Say how far to trust the times

Every live arrival has `trust` and `data_age_seconds`.

- `live`: a fresh prediction from the vehicle.
- `estimated`: worked out from a position a few minutes old. Say "about" and that it's an estimate.
- `planned`: no vehicle has reported yet, so this is the timetable time. Say so.
- `cancelled`: the operator cancelled this run. Say so, and give the next one.

If the data is older than about 4 minutes, say that too.

## Show the board once, at the end

When the question is about a stop's times, answer in text first. Then call `show_stop_view` once, as the last step, with the same `stop_code`, `line`, `to_stop`, `date` and `from_time`, and `language` set to `he` or `en` to match the rider. The board updates itself for 15 minutes, so don't call it again for fresher times. Call `show_line_map` only when the rider asks to see a line's route or map.

## Trips with more than one part

For a trip such as "bus, walk, train", or when there are several ways to get there:

1. Find each boarding stop with `search_stops`.
2. Plan the ways. Check that each ride exists with `get_stop_schedule`, using `to_stop` for where it ends.
3. Call `get_route_times` once with the ways that make sense, each as its walks and rides in order. For a train give `mode: "rail"`, not a train number.
4. Read each departure's `status`. `tight` is a change with under 2 minutes to spare. `missed` means the ride you counted on leaves too early, so the times already use the next one: say so. `cancelled` means the first ride doesn't run.

Say which way you suggest and why, by what matters to the rider: getting there first, fewer changes or less walking. Tell the rider the route is your suggestion and the times come from live data. Never present the route as coming from the server.

Answer in text first. Then call `show_routes` once, as the last step, with the same `ways`, `depart_after` and `date`, the names of both ends, your `pick` with its reason, and `language`. The rider can tap a way there for its walks, rides and changes, and it updates itself for 15 minutes. If a ride is cancelled or a change is missed, it says so beside your pick, so don't call it again for fresher times.

## Lines and vehicles

- `search_lines` finds a line by its number, operator or destination. Its `line_ref` is one route in one direction.
- `get_line_stops` gives a line's stops in order. `get_line_schedule` gives its times for a day. `get_line_vehicles` shows where its vehicles are now.
- Line numbers repeat across cities, so check the operator and the destination.

## Good to know

- All times are Israel time. Service is reduced on Friday afternoon, Saturday and holidays.
- Trains show up as the operator "רכבת ישראל", and their line number is the train number.
- If a tool says a stop code wasn't found, search for the stop. Never guess a code.
- Answer in the rider's language. In Hebrew, give stop names as the tools return them.
