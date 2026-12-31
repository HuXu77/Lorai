import { it } from 'vitest';
import fs from 'fs';
import { parseToAbilityDefinition } from '../../engine/ability-parser';

/** Not a check: with PARSE_DUMP=<file> it writes what every card parses to, for scripts/parse-diff.sh. */
it.runIf(process.env.PARSE_DUMP)('writes the parse of every card', () => {
    const cards: any[] = require('../../../allCards.json').cards;
    const lines = cards.map(card => `${card.fullName} #${card.id}\t`
        + JSON.stringify(parseToAbilityDefinition(card), (key, value) => key === 'id' ? undefined : value));
    fs.writeFileSync(process.env.PARSE_DUMP!, lines.join('\n') + '\n');
});
