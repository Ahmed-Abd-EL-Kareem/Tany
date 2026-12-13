import { describe, it, expect } from 'vitest';
import { ESLint } from 'eslint';

describe('Architecture boundary lint rules', () => {
  const eslint = new ESLint();

  async function restrictedRuleIds(code: string, filePath: string): Promise<string[]> {
    const [result] = await eslint.lintText(code, { filePath });
    return result.messages
      .filter((m) => m.ruleId === 'no-restricted-imports')
      .map((m) => m.ruleId as string);
  }

  it('forbids cross-module internal imports and permits root index imports', async () => {
    expect(
      await restrictedRuleIds(
        "import { staffRepository } from '@/modules/staff/repository.js';\nconsole.log(staffRepository);\n",
        'src/modules/branches/sample.ts',
      ),
    ).toContain('no-restricted-imports');

    expect(
      await restrictedRuleIds(
        "import { staffService } from '@/modules/staff/index.js';\nconsole.log(staffService);\n",
        'src/modules/branches/sample.ts',
      ),
    ).toHaveLength(0);
  });

  it('forbids relative parent escapes from top-level module files while allowing intra-module relative imports', async () => {
    expect(
      await restrictedRuleIds(
        "import { programsService } from '../programs/service.js';\nconsole.log(programsService);\n",
        'src/modules/branches/sample.ts',
      ),
    ).toContain('no-restricted-imports');

    expect(
      await restrictedRuleIds(
        "import { programsService } from '../programs/index.js';\nconsole.log(programsService);\n",
        'src/modules/branches/sample.ts',
      ),
    ).toContain('no-restricted-imports');

    expect(
      await restrictedRuleIds(
        "import { branchService } from './service.js';\nconsole.log(branchService);\n",
        'src/modules/branches/sample.ts',
      ),
    ).toHaveLength(0);
  });

  it('allows single-level intra-module relative imports in nested subfolders while forbidding multi-level escapes', async () => {
    expect(
      await restrictedRuleIds(
        "import type { WalletConfig } from '../types.js';\nexport type { WalletConfig };\n",
        'src/modules/wallet/clients/sample.ts',
      ),
    ).toHaveLength(0);

    expect(
      await restrictedRuleIds(
        "import { programsService } from '../../programs/service.js';\nconsole.log(programsService);\n",
        'src/modules/wallet/clients/sample.ts',
      ),
    ).toContain('no-restricted-imports');

    expect(
      await restrictedRuleIds(
        "import { programsService } from '@/modules/programs/service.js';\nconsole.log(programsService);\n",
        'src/modules/wallet/clients/sample.ts',
      ),
    ).toContain('no-restricted-imports');
  });

  it('forbids deep module imports from routes, jobs, platform, db, and scripts', async () => {
    for (const filePath of [
      'src/routes/sample.ts',
      'src/jobs/sample.ts',
      'src/platform/sample.ts',
      'src/db/sample.ts',
      'scripts/sample.ts',
    ]) {
      expect(
        await restrictedRuleIds(
          "import { staffRepository } from '@/modules/staff/repository.js';\nconsole.log(staffRepository);\n",
          filePath,
        ),
      ).toContain('no-restricted-imports');

      expect(
        await restrictedRuleIds(
          "import { staffRepository } from '../modules/staff/repository.js';\nconsole.log(staffRepository);\n",
          filePath,
        ),
      ).toContain('no-restricted-imports');

      expect(
        await restrictedRuleIds(
          "import { staffService } from '@/modules/staff/index.js';\nconsole.log(staffService);\n",
          filePath,
        ),
      ).toHaveLength(0);
    }
  });
});
