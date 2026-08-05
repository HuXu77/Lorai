import * as fs from 'fs';
import * as path from 'path';

/**
 * Guard against catch blocks that swallow errors.
 *
 * A `catch` that neither rethrows nor logs at warn/error turns a failure into a silent
 * behaviour change. That is how a failed Bodyguard prompt came to silently decide the card
 * entered play ready, and how a failed target choice let an effect continue with no target
 * and quietly do nothing — both at `logger.debug`, i.e. invisible in practice.
 *
 * The rule enforced here: a catch block must do at least one of
 *   - rethrow,
 *   - log at `warn`/`error`, or
 *   - carry a `benign:` comment inside the catch explaining why swallowing is correct.
 *
 * `debug`/`info` logging does NOT satisfy the rule on its own, because nobody reads it.
 *
 * The justification lives at the call site rather than in a list here on purpose: a central
 * allowlist grants a whole file a permanent exemption, so the NEXT swallow added to that
 * file inherits it silently. A marker comment can only ever excuse the one block it sits in,
 * and it is visible to anyone reading or reviewing that code.
 */

const ROOTS = ['src/engine', 'src/app', 'src/components', 'src/utils'];
const ROOT = path.resolve(__dirname, '../../..');

/** A catch block may be excused only by an explicit, written justification at the site. */
const BENIGN_MARKER = /\bbenign:/i;

function sourceFiles(): string[] {
    const out: string[] = [];
    const walk = (d: string) => {
        if (!fs.existsSync(d)) return;
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
            const f = path.join(d, e.name);
            if (e.isDirectory()) walk(f);
            else if (/\.tsx?$/.test(f)) out.push(f);
        }
    };
    ROOTS.forEach(r => walk(path.join(ROOT, r)));
    return out;
}

/** Find catch blocks that neither rethrow nor log loudly. */
function findSwallowing(file: string): number[] {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    const hits: number[] = [];

    for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/\}?\s*catch\s*(\([^)]*\))?\s*\{(.*)$/);
        if (!m) continue;

        // Walk forward until the catch block's braces balance.
        let depth = 1;
        const body: string[] = [];
        for (let j = i; j < lines.length; j++) {
            const seg = j === i ? m[2] : lines[j];
            for (const ch of seg) {
                if (ch === '{') depth++;
                else if (ch === '}') depth--;
            }
            body.push(seg);
            if (depth <= 0) break;
        }

        const raw = body.join('\n');
        const code = raw
            .replace(/\/\*[\s\S]*?\*\//g, '')
            .replace(/\/\/[^\n]*/g, '')
            .replace(/[{}]/g, '')
            .trim();

        const rethrows = /\bthrow\b/.test(code);
        const loud = /logger\.(error|warn)|console\.(error|warn)/.test(code);
        const justified = BENIGN_MARKER.test(raw); // comments deliberately NOT stripped here
        if (!rethrows && !loud && !justified) hits.push(i + 1);
    }
    return hits;
}

describe('No swallowed errors', () => {
    it('every catch block rethrows, logs loudly, or is justified at the site', () => {
        const offenders: string[] = [];

        for (const file of sourceFiles()) {
            const hits = findSwallowing(file);
            if (hits.length) {
                offenders.push(`  ${path.relative(ROOT, file)} — line(s) ${hits.join(', ')}`);
            }
        }

        expect(
            offenders,
            'These catch blocks swallow errors: they neither rethrow nor log at warn/error, ' +
            'so a failure there becomes a silent behaviour change. Either log loudly ' +
            '(saying what was assumed instead), rethrow, or — if swallowing really is ' +
            'correct — write a `// benign: <reason>` comment inside the catch:\n' +
            offenders.join('\n')
        ).toEqual([]);
    });
});
