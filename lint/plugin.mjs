// Oxlint JS plugin with the app's own rules.

const HAN = /\p{Script=Han}/u;

/** User-visible Chinese belongs in src/assets/translations. */
const noHanOutsideTranslations = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Disallow Chinese text in code; put it in src/assets/translations.',
    },
    messages: {
      han: 'Move this text into src/assets/translations and use t().',
    },
    schema: [],
  },
  create(context) {
    const check = (node, text) => {
      if (typeof text === 'string' && HAN.test(text)) {
        context.report({ node, messageId: 'han' });
      }
    };
    return {
      Literal: node => check(node, node.value),
      TemplateElement: node => check(node, node.value.cooked ?? node.value.raw),
      JSXText: node => check(node, node.value),
    };
  },
};

const isPromise = node =>
  node?.type === 'NewExpression' && node.callee.name === 'Promise';

/** Whether a call's wait is 0 or left out: a turn of the event loop. */
const isOneTurn = delay =>
  delay === undefined || (delay.type === 'Literal' && delay.value === 0);

const isFunction = node => /Function/.test(node.type);

const findParent = (node, matches) => {
  let parent = node.parent;
  while (parent && !matches(parent)) {
    parent = parent.parent;
  }
  return parent;
};

/**
 * Whether a wait is between two looks at something (in a loop), or a mock's
 * own delay rather than the test's.
 */
const isPollOrMock = promise => {
  const around = findParent(
    promise,
    node => isFunction(node) || /^(For|While|DoWhile)/.test(node.type),
  );
  return (
    !!around &&
    (!isFunction(around) ||
      !!around.parent?.callee?.property?.name?.startsWith('mockImplementation'))
  );
};

/**
 * `new Promise(resolve => setTimeout(resolve, 50))` in a test: too short on a
 * busy machine, wasted on a fast one.
 */
const noFixedWaitsInTests = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow waiting a fixed time in a test.',
    },
    messages: {
      wait: 'Wait for what the test needs (waitFor, expect.poll) or move a fake clock on (jest.useFakeTimers) instead of waiting a fixed time.',
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const { callee, arguments: args } = node;
        if (callee.property?.name === 'waitForTimeout') {
          context.report({ node, messageId: 'wait' });
          return;
        }
        if (callee.name !== 'setTimeout' || isOneTurn(args[1])) {
          return;
        }
        // The function handed to a promise: does the timer only resolve it?
        const executor = findParent(node, isFunction);
        const promise = executor?.parent;
        if (
          isPromise(promise) &&
          args[0]?.type === 'Identifier' &&
          args[0].name === executor.params[0]?.name &&
          !isPollOrMock(promise)
        ) {
          context.report({ node, messageId: 'wait' });
        }
      },
    };
  },
};

export default {
  meta: { name: 'learnx' },
  rules: {
    'no-fixed-waits-in-tests': noFixedWaitsInTests,
    'no-han-outside-translations': noHanOutsideTranslations,
  },
};
