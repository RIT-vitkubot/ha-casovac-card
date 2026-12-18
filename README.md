# casovac-card

Lovelace karta pro Home Assistant: dlaždice „Časovač“, po kliknutí okno s otočnými koly (hodiny + minuty), kde se nastaví, za jak dlouho se má entita zapnout nebo vypnout.

```yaml
type: custom:casovac-card
entity: switch.xxx
timer: timer.xxx            # helper Časovač (restore: true)
action_entity: input_select.xxx   # volby: zapnout / vypnout
name: Časovač
# volitelně: level_entity: input_select.xxx (stupně), default_level: "1", subject: Rekuperace
```

Samotné přepnutí dělá automatizace na `timer.finished`, takže časovač běží v HA.
