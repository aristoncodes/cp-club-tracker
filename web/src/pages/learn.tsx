import { Card } from '../ui';

export function Learn() {
  return (
    <div className="flex flex-col gap-5">
      <h1 className="display text-[40px] leading-none tracking-[-0.035em] sm:text-[52px]">Learn</h1>
      <Card>
        <p className="text-muted">Learn is on its way. Ladders, topics and problems from CP Ladder land here soon.</p>
      </Card>
    </div>
  );
}
