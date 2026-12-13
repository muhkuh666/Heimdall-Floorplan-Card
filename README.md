# Heimdall Floorplan Card

**Interactive floor plan card for Home Assistant.** Place lights, shutters, sensors and devices on your own SVG floor plan. Rooms glow when their lights are on, shutters show their position, and doors, windows and alarms stand out at a glance.

*Heimdall is the Norse watchman who sees everything.*

![Preview](images/preview.png)

## Features

- **Your own floor plan**: any SVG works. Plans made with the included converter also have *rooms*, which light up and can be tapped.
- **Room glow**: a room takes on the colour and brightness of its lights. Switches can count as room lights too (`room_light: true`).
- **Lights**: tap to toggle, hold for details. Shows brightness and the actual light colour.
- **Shutters / covers**: position shown as a fill level plus a %, with an animation while moving.
- **Sensors**: temperature, humidity and CO₂ are colour-coded (comfort ranges). Any other sensor shows its value.
- **Doors, windows, motion, smoke, leaks**: orange when open, blue for motion, red and blinking for alarms.
- **Thermostats, media players, vacuums, locks, persons, switches, scenes, scripts, buttons**: all work.
- **Header summary**: lights on · open · motion · alarms.
- **Move on the card**: tap the ✥ button in the corner of the card and drag the icons. Positions are saved straight into the dashboard (UI-managed dashboards, admin users); tap ✓ when done.
- **Room borders, walls & splitting** (editor → *Edit room borders*): drag corners, add corners with “+”, delete corners, **split a room with a line** (optionally drawn as a wall), **draw walls**, draw new rooms, hide rooms or reset them to the original.
- **Straight walls & wall editing**: while drawing, a preview line snaps to 0°/90° and to existing wall ends. Tap a wall to drag its ends or move it as a whole, straighten it, switch between inner and outer wall, or delete it.
- **Doors & windows** (editor → *Doors & windows*): add doors and windows with two taps on the wall, remove wall pieces, flip the door swing or hinge. Every door and window (also those from the plan) can be **moved by dragging, rotated in 15°/90° steps or removed**. When you move or remove a door or window from the plan, its old opening is walled up automatically. Doors and windows **snap straight into the nearest wall**: placed and moved ones sit in the middle of the wall, take its direction and use its thickness (switch off with “snap into walls”).
- **Visual editor**: tap *Place item*, tap the plan, pick the entity. You can drag dots around, and the room is detected automatically. **Fill from HA areas** places the devices of every HA area whose name matches a room. You can rename rooms.
- Colour schemes shared with the whole card family. German & English.

## Installation

### HACS (custom repository)
1. HACS → ⋮ → *Custom repositories* → `https://github.com/muhkuh666/Heimdall-Floorplan-Card`, category **Dashboard**.
2. Install *Heimdall Floorplan Card*, then reload the browser.

### Manual
Copy `heimdall-floorplan-card.js` to `/config/www/` and add the resource `/local/heimdall-floorplan-card.js` (type *JavaScript module*).

### Floor plans
Put one SVG per floor into `/config/www/heimdall/` (e.g. `eg.svg`). It is then available as `/local/heimdall/eg.svg`. To try it out, use `examples/demo.svg`.

## Example

```yaml
type: custom:heimdall-floorplan-card
title: Erdgeschoss
image: /local/heimdall/eg.svg
room_tap: lights          # tap a room = toggle its lights (none = off)
room_names:
  wohnen: Wohnzimmer
items:
  - entity: light.wohnzimmer
    x: 62                 # position in % of the plan width
    y: 20                 # position in % of the plan height
  - entity: cover.wohnzimmer
    x: 70
    y: 5
  - entity: sensor.wohnzimmer_temperatur
    x: 88
    y: 36
  - entity: switch.kuechenlicht
    x: 22
    y: 48
    room_light: true      # this switch makes the room glow
    icon: mdi:ceiling-light
  - entity: binary_sensor.haustuer
    x: 51
    y: 86
```

### Card options

| Option | Default | Description |
|---|---|---|
| `image` | – | Path to the SVG floor plan |
| `title` | – | Title in the header |
| `theme` | `auto` | `auto`, `light`, `dark`, `gold`, `aurora`, `ember`, `inferno`, `muspel`, `frost`, `glacier`, `midnight` |
| `show_header` | `true` | Header with summary chips |
| `show_room_names` | `true` | Room names on the plan |
| `room_glow` | `true` | Rooms glow when their lights are on |
| `room_tap` | `none` | `lights` = tapping a room toggles its lights |
| `icon_size` | `34` | Icon size in px (scales down on small cards) |
| `room_names` | – | Rename rooms: `room-id: Name` |
| `show_edit_button` | `true` | ✥ button for moving icons directly on the card |
| `rooms` | – | Edited / new / hidden rooms (written by the editor): `id: {name, points: [[x,y],…], hidden}` |
| `walls` | – | Extra walls (written by the editor): `[[x1,y1,x2,y2,thickness_m?], …]` in % |
| `openings` | – | Added doors / windows / removed wall pieces (written by the editor): `[{type: door\|window\|gap, x1, y1, x2, y2, flip}, …]` |
| `ops` | – | Changes to doors/windows of the plan (written by the editor): `id: {dx, dy, a, hidden}` |

### Item options

| Option | Description |
|---|---|
| `entity` | Entity ID |
| `x`, `y` | Position in % |
| `name`, `icon` | Optional overrides |
| `display` | `auto`, `icon`, `icon_value`, `value`, `name` |
| `tap_action` | `auto` (toggles lights/switches, runs scenes/scripts, otherwise details), `toggle`, `more-info`, `none` |
| `room` | Room ID (normally detected automatically) |
| `room_light` | Treat a switch as a room light (glow + room tap) |

Hold an item to open its details at any time.

## Making floor plans from CAD (DXF)

`tools/dxf2floors.py` turns a DXF floor plan into one clean SVG per floor. It removes dimensions, pipes and area texts, and detects the rooms (including room names). It is tuned for German CAD layer names (WÄNDE, FENSTER, TÜREN, TREPPEN, SCHRAFFUREN …).

```bash
pip install ezdxf shapely
python3 tools/dxf2floors.py plan.dxf out --y 44:62 \
  --floor eg:Erdgeschoss:99:115 --floor og:Obergeschoss:116:132
```

Any other SVG works too. For rooms that glow, give `<path>` elements a `data-room="id"` and `data-name="Name"` attribute (see `examples/demo.svg`).

---

## 🇩🇪 Kurz auf Deutsch

Mit der Karte platzierst du Lichter, Rollläden, Sensoren und Geräte auf deinem eigenen Grundriss. Über das ✥-Symbol auf der Karte lassen sich die Symbole direkt verschieben; die Position wird im Dashboard gespeichert. Im Editor kannst du unter **Raumgrenzen bearbeiten** Ecken ziehen, Räume mit einer Linie **teilen**, **Wände ziehen** (rasten gerade bei 0°/90° ein) und neue Räume zeichnen. Eine Wand antippen, dann lassen sich ihre Enden ziehen, die ganze Wand verschieben, begradigen, die Dicke umschalten oder die Wand löschen. Unter **Türen & Fenster** setzt du neue Türen und Fenster mit zwei Taps. Alle Türen und Fenster, auch die aus dem Plan, lassen sich verschieben, drehen und entfernen; die alte Öffnung wird dabei zugemauert. Türen und Fenster rasten dabei gerade und mittig in die nächste Wand ein und übernehmen deren Richtung und Dicke. Räume leuchten in der Farbe ihrer Lichter, und ein Tipp auf einen Raum schaltet dessen Licht. Rollläden zeigen ihren Behang, Fenster und Türen sind farbig markiert, Alarme blinken. Im Editor tippst du auf **Element setzen**, dann auf den Grundriss, und wählst die Entität. Punkte lassen sich verschieben. **Aus HA-Bereichen füllen** übernimmt alle Geräte der HA-Bereiche, die wie die Räume heißen. Grundrisse als SVG in `/config/www/heimdall/` ablegen.

☕ Gefällt dir die Karte? → [Buy Me a Coffee](https://buymeacoffee.com/muhkuh666)

MIT License
