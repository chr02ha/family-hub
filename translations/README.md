# Translations

Each file here is one language of Family Hub. English (`en.json`) is the reference and the default.

## Add a language

1. Copy `en.json` to `<code>.json`, using the language code (`de.json`, `fr.json`, `pt-BR.json`).
2. Set the three entries at the top:
   - `_language`: the name of the language in that language (`Deutsch`);
   - `_locale`: the locale for dates and numbers (`de-DE`);
   - `_keyboard`: the letter rows of the wall keyboard, separated by spaces (`qwertzuiopü asdfghjklöä yxcvbnmß-`).
3. Translate the values. Leave the keys and the `{placeholders}` as they are.
4. Run `npm test`. It reports wrong keys or placeholders, and how many texts are still missing.
5. Open a pull request. The new language shows up in Settings by itself; no code changes are needed.

A partial translation is welcome: missing texts are shown in English.

## Plurals

Keys ending in `.one`, `.few` and `.other` depend on a number. Use the categories your language needs
(`zero`, `one`, `two`, `few`, `many`, `other`, as in [Unicode CLDR](https://cldr.unicode.org/index/cldr-spec/plural-rules)).
`.other` is the fallback.

## Not covered yet

The thoughts of the day and the server's own Home Assistant notifications exist in English and Romanian only (other
languages get English). The names of the app options are in the
[app repository](https://github.com/chr02ha/family-hub-addon/tree/main/family_hub/translations).
