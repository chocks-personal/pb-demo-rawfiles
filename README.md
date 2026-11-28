# pb-demo-rawfiles

A responsive, dark-mode calculator built with plain HTML, CSS and JavaScript. It has no dependencies and no build step.

## Run it

Open `index.html` in any modern browser.

## Features

- `+`, `−`, `×`, `÷` with standard operator precedence (`2 + 3 × 4 = 14`), evaluated by a small recursive-descent parser (no `eval()`)
- `AC` resets the expression and the history, `DEL` removes the last digit or operator, `+/−` toggles the sign, `%` divides the current value by 100
- Only one decimal point per number
- Two-line display: the expression above, the current value or result below
- Session history panel: click a past result to reuse it in the current calculation
- Results are rounded to 15 significant digits, so `0.1 + 0.2` shows `0.3`
- Division by zero and incomplete expressions show `Error`, which clears on the next key

### Keyboard

| Key | Action |
| --- | --- |
| `0`–`9`, `.` | Enter digits and the decimal point |
| `+` `-` `*` `/` | Operators |
| `Enter` or `=` | Evaluate |
| `Backspace` | Delete |
| `Escape` | All clear |
| `%` | Percent |

## Tests

```sh
node --test tests/*.test.js
```

`script.js` exports its calculation engine when loaded under Node, so the tests exercise the same code the page runs.
