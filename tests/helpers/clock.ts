export class TestClock {
  private frozenTime: Date | null = null;

  public now(): Date {
    return this.frozenTime ? new Date(this.frozenTime) : new Date();
  }

  public nowIso(): string {
    return this.now().toISOString();
  }

  public freeze(date?: Date | string | number): Date {
    const targetDate = date !== undefined ? new Date(date) : new Date();
    this.frozenTime = targetDate;
    return new Date(this.frozenTime);
  }

  public advance(ms: number): Date {
    if (!this.frozenTime) {
      this.frozenTime = new Date();
    }
    this.frozenTime = new Date(this.frozenTime.getTime() + ms);
    return new Date(this.frozenTime);
  }

  public unfreeze(): void {
    this.frozenTime = null;
  }

  public isFrozen(): boolean {
    return this.frozenTime !== null;
  }
}

export const clock = new TestClock();
