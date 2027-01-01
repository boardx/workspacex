import importlib.util,json,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
spec=importlib.util.spec_from_file_location('host',Path(__file__).parents[1]/'scripts/unified-release-host.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class HostTests(unittest.TestCase):
 def test_authenticated_mirror_is_confined_to_the_same_registry_and_digest(self):
  cfg={'registryPrefix':'registry.example/team','livekitMirrorRepository':'livekit-server'}
  host=m.Host(cfg,'/unused','/private/dockercfg')
  with patch.object(m.livekit.Service,'ensure'):
   host.ensure_livekit()
   self.assertEqual(host.livekit.image,'registry.example/team/livekit-server@'+m.livekit.IMAGE.split('@')[1])
   self.assertEqual(host.livekit.docker,['/usr/bin/docker','--config','/private/dockercfg'])
   for name in ['elsewhere.example/image','server:latest','--untrusted','']:
    cfg['livekitMirrorRepository']=name
    with self.assertRaisesRegex(ValueError,'LIVEKIT_INVALID_MIRROR'):host.ensure_livekit()
   del cfg['livekitMirrorRepository']
   host.ensure_livekit()
   self.assertEqual(host.livekit.docker,['/usr/bin/docker'])
   self.assertEqual(host.livekit.image,m.livekit.IMAGE)
 def test_backup_never_writes_bytecode_into_the_immutable_worker(self):
  with tempfile.TemporaryDirectory() as d:
   host=m.Host({},d,d)
   with patch.object(host,'run',return_value=b'{}') as run:
    host.hook('backupCommand',{},Path(d))
    self.assertEqual(run.call_args.args[0][1:3],['-I','-B'])
 def test_stopping_writers_never_stops_local_database(self):
  for env in ('devapp','cn','us'):
   with self.subTest(env=env),tempfile.TemporaryDirectory() as d:
    host=m.Host({'environment':env,'project':'app','services':{'api':'api','web':'web','postgres':'postgres'}},d,d)
    with patch.object(host,'run') as run:host.stop({'compose':'old.json'})
    args=run.call_args.args[0];self.assertEqual(args[-3:],['stop','api','web']);self.assertNotIn('postgres',args)
 def test_failed_hook_result_is_retained(self):
  with tempfile.TemporaryDirectory() as d:
   host=m.Host({'project':'app','migrationCommand':['/fixed/driver','{api_image}','{mode}']},d,d)
   result={'status':'RECONCILE_REQUIRED','stage':'commit'}
   with patch.object(host,'migration_command',return_value=['driver']),patch.object(m.process,'cleanup_container'),patch.object(host,'run',return_value=json.dumps(result).encode()) as run:
    self.assertEqual(host.plan({'apiImage':'sha256:abc'},Path(d)),result)
   self.assertTrue(run.call_args.kwargs['allow_failure']);self.assertEqual(json.loads((Path(d)/'migrationCommand-plan.json').read_text()),result)
 def test_backup_cannot_claim_an_absent_file(self):
  with tempfile.TemporaryDirectory() as d:
   host=m.Host({},d,d)
   with patch.object(host,'hook',return_value={'status':'COMPLETE','path':d+'/backup/missing.dump'}):
    with self.assertRaisesRegex(ValueError,'BACKUP_FILE_MISSING'):host.backup(Path(d))
 def test_runtime_database_identity_must_match_environment_config(self):
  host=m.Host({'database':{'host':'rds.example','port':5432,'name':'cn'}},'/unused','/unused')
  host.database_binding({'PGHOST':'rds.example','PGDATABASE':'cn','PGPORT':'5432'})
  for env in [{'PGHOST':'other','PGDATABASE':'cn'},{'PGHOST':'rds.example','PGDATABASE':'clone'}]:
   with self.assertRaisesRegex(ValueError,'APPLICATION_DATABASE_MISMATCH'):host.database_binding(env)
 def test_hook_timeout_cleans_its_own_container(self):
  with tempfile.TemporaryDirectory() as d:
   host=m.Host({'migrationCommand':['docker','run','--name','{worker}']},d,d)
   with patch.object(host,'migration_command',return_value=['driver']),patch.object(host,'run',side_effect=TimeoutError()),patch.object(m.process,'cleanup_container') as cleanup:
    with self.assertRaises(TimeoutError):host.plan({'apiImage':'sha256:abc'},Path(d))
   self.assertRegex(cleanup.call_args.args[1],r'^wsx-unified-[a-f0-9]{32}$')
 def test_runtime_verifier_receives_docker_arguments_without_duplicate_executable(self):
  with tempfile.TemporaryDirectory() as d:
   path=Path(d)/'compose.json';path.write_text('{}');path.chmod(0o600)
   host=m.Host({'project':'app','services':{'api':'api'},'health':{}},d,d)
   version={'compose':str(path),'composeSha256':m.engine.sha_file(path),'images':{'api':'sha256:abc'}}
   with patch.object(m.consumer,'trusted'),patch.object(m.engine,'verify_runtime') as verify:host.verify(version)
   self.assertEqual(verify.call_args.args[1][0],'compose')
 def test_devapp_requires_the_published_candidate_marker(self):
  source='a'*40
  with tempfile.TemporaryDirectory() as d:
   path=Path(d)/'compose.json';path.write_text('{}');path.chmod(0o600)
   host=m.Host({'environment':'devapp','project':'app','services':{'web':'web'}},d,d)
   version={'compose':str(path),'composeSha256':m.engine.sha_file(path),'images':{'web':'sha256:abc'},'sourceRevision':source}
   with patch.object(m.consumer,'trusted'),patch.object(m.engine,'verify_runtime'),patch.object(m.subprocess,'run') as public:
    host.verify(version)
    public.assert_not_called()
    version['publicDeploymentMarker']=source
    public.return_value.stdout=json.dumps({'deploymentMarker':source}).encode()+b'\n200'
    host.verify(version)
    command=public.call_args.args[0]
    self.assertEqual(command[0],'/usr/bin/curl')
    self.assertEqual(command[-1],'https://devapp.boardx.us/.well-known/workspacex-deployment')
    for marker,status in ((source,'403'),('b'*40,'200')):
     with self.subTest(marker=marker,status=status):
      public.return_value.stdout=json.dumps({'deploymentMarker':marker}).encode()+b'\n'+status.encode()
      with self.assertRaisesRegex(ValueError,'DEVAPP_PUBLIC_MARKER_MISMATCH'):host.verify(version)
