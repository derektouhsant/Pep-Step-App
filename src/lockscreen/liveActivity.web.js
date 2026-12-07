import { WebPlugin } from '@capacitor/core';

export class PepStepLiveActivityWeb extends WebPlugin {
  async start() {
    return { supported: false, running: false, started: false };
  }

  async update() {
    return { supported: false, running: false, started: false };
  }

  async end() {
    return { supported: false, running: false };
  }

  async status() {
    return { supported: false, running: false, day: '', activitiesEnabled: false };
  }
}
