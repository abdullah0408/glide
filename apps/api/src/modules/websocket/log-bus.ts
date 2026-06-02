type LogSubscriber = (deploymentId: string, chunk: string) => void;

const subscribers = new Set<LogSubscriber>();

export const logBus = {
  subscribe(fn: LogSubscriber): () => void {
    subscribers.add(fn);
    return () => {
      subscribers.delete(fn);
    };
  },

  publish(deploymentId: string, chunk: string): void {
    for (const fn of subscribers) {
      fn(deploymentId, chunk);
    }
  },
};
