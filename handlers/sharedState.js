'use strict';

const sharedState = {
  autoReact: {},
  antiSpam: {},
  antiSpamStrikes: {},   // { [threadId]: { [userId]: { count, lastAt } } }
  warns: {},
  games: {},
  attendance: {},
  ghostMode: false,
  cnameState: {},
  autoReactUsers: {},
  autoReactWords: {},
  smartReact: false,
};

module.exports = sharedState;