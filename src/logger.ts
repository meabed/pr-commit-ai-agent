import { createConsola } from 'consola';

export const logger = createConsola({});

// An error means that the command did not do its work, so scripts must see it fail. A problem that the run can
// continue after is a warning.
logger.addReporter({
  log: ({ type }) => {
    if (type === 'error') {
      process.exitCode = 1;
    }
  }
});
