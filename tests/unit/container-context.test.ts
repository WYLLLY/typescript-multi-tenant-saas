import { expect, it } from 'vitest';
import {
  assertLocalDockerEndpoint,
  selectDockerEnvironment,
} from '../../scripts/container-common.mjs';

it('rejects an inherited unrelated Docker context before contacting any daemon', () => {
  expect(() => selectDockerEnvironment({ DOCKER_CONTEXT: 'unrelated-production' })).toThrow(
    'LOCAL_CONTAINER_CONTEXT_REFUSED',
  );
});
it('rejects remote host overrides before any daemon contact', () =>
  expect(() =>
    selectDockerEnvironment({ DOCKER_HOST: 'tcp://unrelated.example.test:2376' }),
  ).toThrow('LOCAL_CONTAINER_CONTEXT_REFUSED'));
it('permits default only under the explicit CI profile', () => {
  expect(() => selectDockerEnvironment({ DOCKER_CONTEXT: 'default' })).toThrow(
    'LOCAL_CONTAINER_CONTEXT_REFUSED',
  );
  expect(
    selectDockerEnvironment({ CI: 'true', APP_MODE: 'ci', OPERATIONS_DOCKER_CONTEXT: 'default' })
      .DOCKER_CONTEXT,
  ).toBe('default');
});
it('strips conflicting Docker transport/config variables', () => {
  const env = selectDockerEnvironment({
    DOCKER_TLS_VERIFY: '1',
    DOCKER_CERT_PATH: '/unrelated',
    DOCKER_CONFIG: '/unrelated',
    PATH: '/synthetic',
  });
  expect(env).toEqual({ DOCKER_CONTEXT: 'colima-apiqa', PATH: '/synthetic' });
});
it('accepts only the authorized local Unix endpoints', () => {
  expect(() =>
    assertLocalDockerEndpoint(
      'colima-apiqa',
      'unix:///synthetic/.colima/apiqa/docker.sock',
      '/synthetic',
    ),
  ).not.toThrow();
  expect(() => assertLocalDockerEndpoint('default', 'unix:///var/run/docker.sock')).not.toThrow();
  for (const endpoint of ['tcp://127.0.0.1:2376', 'unix:///unrelated.sock', 'ssh://localhost'])
    expect(() => assertLocalDockerEndpoint('colima-apiqa', endpoint, '/synthetic')).toThrow(
      'LOCAL_CONTAINER_ENDPOINT_REFUSED',
    );
});
