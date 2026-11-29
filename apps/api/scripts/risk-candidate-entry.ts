/** Bundled into each immutable candidate. Reads only the runtime-supplied request file; no external tools. */
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {assessDeclaredRisks} from '../src/domain/work-content/risk-assessment-candidate';
const input=JSON.parse(readFileSync(join(process.env.SKILL_SANDBOX_INPUT_DIR??'.','request.json'),'utf8'));
writeFileSync(join(process.env.SKILL_SANDBOX_OUT_DIR??'.','risk-assessment.json'),JSON.stringify(assessDeclaredRisks(input))+'\n');
