import { compose } from './container-common.mjs';
compose(['up', '-d', '--wait', 'db', 'mail']);
compose(['--profile', 'tools', 'run', '--rm', 'migrate', 'node', 'migration-tool/provision.js']);
compose(['--profile', 'tools', 'run', '--rm', 'migrate']);
compose(['up', '-d', '--wait', '--wait-timeout', '120', 'web', 'api', 'worker', 'edge']);
