import { defineRailway, project, service } from 'railway/iac';

export const partial = 'fluratlas-frontend';

export default defineRailway(() => project('FlurAtlas', {
  variables: { managed: false },
  resources: [service('fluratlas-frontend', {
    build: { builder: 'DOCKERFILE' },
    healthcheck: '/',
    healthcheckTimeout: 60
  })]
}));
