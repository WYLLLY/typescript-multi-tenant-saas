import { expect, it } from 'vitest';
import { resolve } from 'node:path';
import { docker, imagePolicy } from '../../scripts/container-common.mjs';

it('exposes only public fixture inodes to Linux UID1000 despite producer UID1001 and umask077', () => {
  // The hard links expose the same inodes without traversing the host-private
  // parent, as a file bind mount does. All data lives in this disposable tmpfs.
  const writer = `import {createLogProbeFixtures} from '/fixture-helper.mjs'; process.umask(0o077); const f=await createLogProbeFixtures('{log {output discard}}\\nhttps://localhost:3447 {tls internal}', '/tmp/fixture-root'); console.log(JSON.stringify({directory:f.directory,baselinePath:f.baselinePath,fixedPath:f.fixedPath}));`;
  const controller = `const fs=require('node:fs'),cp=require('node:child_process'); fs.mkdirSync('/tmp/fixture-root',{mode:0o777}); fs.chmodSync('/tmp/fixture-root',0o777); const writer=cp.spawnSync(process.execPath,['--input-type=module','-e',${JSON.stringify(writer)}],{uid:1001,gid:1001,encoding:'utf8'}); if(writer.status!==0)throw Error('FIXTURE_WRITER_FAILED'); const f=JSON.parse(writer.stdout); if((fs.statSync(f.directory).mode&511)!==448)throw Error('HOST_DIRECTORY_NOT_PRIVATE'); for(const [index,file] of [f.baselinePath,f.fixedPath].entries()){if(fs.statSync(file).uid!==1001)throw Error('WRONG_PRODUCER_UID'); const exposed='/tmp/fixture-root/mounted-'+index; fs.linkSync(file,exposed); const reader=cp.spawnSync(process.execPath,['-e','require("node:fs").readFileSync(process.argv[1])',exposed],{uid:1000,gid:1000,encoding:'utf8'}); if(reader.status!==0){console.log(JSON.stringify({producer:1001,reader:1000,privateParent:true,fixturesReadable:false,umask:'077',reason:reader.stderr.includes('EACCES')?'EACCES':'OTHER'}));process.exit(0);} } console.log(JSON.stringify({producer:1001,reader:1000,privateParent:true,fixturesReadable:true,umask:'077'}));`;
  const result = docker(
    [
      'run',
      '--rm',
      '--network',
      'none',
      '--read-only',
      '--user',
      '0:0',
      '--cap-drop',
      'ALL',
      '--cap-add',
      'SETUID',
      '--cap-add',
      'SETGID',
      '--cap-add',
      'DAC_OVERRIDE',
      '--cap-add',
      'FOWNER',
      '--tmpfs',
      '/tmp:rw,noexec,nosuid,size=16m,mode=1777',
      '--mount',
      `type=bind,src=${resolve('scripts/container-log-fixtures.mjs')},dst=/fixture-helper.mjs,readonly`,
      '--entrypoint',
      'node',
      imagePolicy.node,
      '-e',
      controller,
    ],
    // A cold image pull may emit daemon progress on stderr; only the
    // controller's stdout is the structured fixture result.
    { capture: true, timeout: 90000 },
  );
  expect(JSON.parse(result.trim())).toEqual({
    producer: 1001,
    reader: 1000,
    privateParent: true,
    fixturesReadable: true,
    umask: '077',
  });
}, 120000);
