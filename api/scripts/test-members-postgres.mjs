import { writeFile } from 'node:fs/promises';
import { runMemberPostgresChecks } from '../test/member-postgres.integration.mjs';
if(!process.env.SANIFLOW_TEST_DATABASE_URL||!process.env.SANIFLOW_TEST_OUTPUT)throw new Error('Use somente runner PostgreSQL descartável local.');
const cases=await runMemberPostgresChecks({databaseUrl:process.env.SANIFLOW_TEST_DATABASE_URL});
await writeFile(process.env.SANIFLOW_TEST_OUTPUT,JSON.stringify({escopo:'Gestão de membros PostgreSQL localhost real, Auth/Admin HTTP em testes separados',casos:cases,passou:cases.length>0&&cases.every(row=>row.passou)},null,2));
for(const row of cases)console.log((row.passou?'PASS ':'FAIL ')+row.teste);
if(cases.some(row=>!row.passou))process.exitCode=1;
