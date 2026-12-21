import {connect} from '../src/infrastructure/db.mjs';const db=await connect();await db.migrate();await db.close();console.log('Migrated');
