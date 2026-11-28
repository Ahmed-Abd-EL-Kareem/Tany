import { describe, it, expect } from 'vitest';
import { ESLint } from 'eslint';

describe('Architecture boundary lint rules', () => {
  it('forbids cross-module internal imports and permits root index imports', async () => {
    const eslint = new ESLint();

    const [invalidResult] = await eslint.lintText(
      "import { staffRepository } from '@/modules/staff/repository.js';\nconsole.log(staffRepository);\n",
      { filePath: 'src/modules/branches/sample.ts' },
    );

    expect(invalidResult.messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'no-restricted-imports',
        }),
      ]),
    );

    const [validResult] = await eslint.lintText(
      "import { staffService } from '@/modules/staff/index.js';\nconsole.log(staffService);\n",
      { filePath: 'src/modules/branches/sample.ts' },
    );

    const restrictedMessages = validResult.messages.filter(
      (m) => m.ruleId === 'no-restricted-imports',
    );
    expect(restrictedMessages).toHaveLength(0);
  });
});
