import {problem} from './admin-data'
import {json,type PublicEnv} from './public-equipment'

const current=`NOT EXISTS(SELECT 1 FROM measurement_calibration_events n WHERE n.supersedes_event_id=e.id)`
const visible=`FROM measurement_devices d JOIN public_measurement_models m ON m.model_id=d.model_id JOIN measurement_org_units dep ON dep.id=d.department_id JOIN measurement_lookup_values cls ON cls.id=d.classification_id JOIN measurement_schedules s ON s.device_id=d.id AND s.kind='calibration' WHERE d.calibration_public=1 AND d.retired_at IS NULL`
const fields=`d.id,m.name,m.manufacturer,m.model_name AS model,dep.name AS department,cls.label AS classification,s.interval_months AS calibrationMonths,nullif(max(coalesce(s.legacy_last_on,''),coalesce((SELECT max(e.performed_on) FROM measurement_calibration_events e WHERE e.device_id=d.id AND e.kind='calibration' AND ${current}),'')),'') AS lastCalibrationOn,s.next_due_on AS nextCalibrationOn`
export async function publicCalibration(request:Request,url:URL,env:PublicEnv){
 if(request.method!=='GET'&&request.method!=='HEAD')return problem(405,'지원하지 않는 요청입니다.')
 const db=env.DB.withSession('first-primary'),path=url.pathname
 if(path==='/api/measurements/calibration/devices'){
  const items=await db.prepare(`SELECT ${fields} ${visible} ORDER BY dep.name,m.name,d.id LIMIT 201`).all()
  return items.results.length>200?problem(413,'공개 장비가 많습니다.'):json({items:items.results})
 }
 const device=/^\/api\/measurements\/calibration\/devices\/([\w-]+)$/.exec(path)
 if(device){const item=await db.prepare(`SELECT ${fields} ${visible} AND d.id=?`).bind(device[1]).first();if(!item)return problem(404,'공개 장비를 찾을 수 없습니다.')
  const events=await db.prepare(`SELECT e.kind,e.performed_on AS performedOn,e.result,e.agency FROM measurement_calibration_events e WHERE e.device_id=? AND ${current} ORDER BY e.performed_on DESC,e.id DESC LIMIT 100`).bind(device[1]).all()
  return json({item,events:events.results})
 }
 if(path==='/api/measurements/calibration/projects'){
  const items=await db.prepare(`SELECT p.id,p.year,p.period,p.name,p.starts_on AS startsOn,p.ends_on AS endsOn,p.state,
   (SELECT count(*) FROM measurement_project_targets t JOIN measurement_devices d ON d.id=t.device_id JOIN public_measurement_models m ON m.model_id=d.model_id WHERE t.project_id=p.id AND t.removed_at IS NULL AND d.calibration_public=1 AND d.retired_at IS NULL) AS targetCount,
   (SELECT count(DISTINCT t.device_id) FROM measurement_project_targets t JOIN measurement_devices d ON d.id=t.device_id JOIN public_measurement_models m ON m.model_id=d.model_id JOIN measurement_calibration_events e ON e.device_id=d.id AND e.project_id=p.id WHERE t.project_id=p.id AND t.removed_at IS NULL AND d.calibration_public=1 AND d.retired_at IS NULL AND ${current}) AS completedCount
   FROM measurement_projects p WHERE p.public_visible=1 ORDER BY p.year DESC,p.starts_on DESC,p.id LIMIT 101`).all()
  return items.results.length>100?problem(413,'공개 사업이 많습니다.'):json({items:items.results})
 }
 const project=/^\/api\/measurements\/calibration\/projects\/([\w-]+)$/.exec(path)
 if(project){const item=await db.prepare('SELECT id,year,period,name,starts_on AS startsOn,ends_on AS endsOn,state FROM measurement_projects WHERE id=? AND public_visible=1').bind(project[1]).first();if(!item)return problem(404,'공개 사업을 찾을 수 없습니다.')
  const targets=await db.prepare(`SELECT d.id,m.name,m.manufacturer,m.model_name AS model,dep.name AS department,cls.label AS classification,(SELECT e.result FROM measurement_calibration_events e WHERE e.device_id=d.id AND e.project_id=? AND ${current} ORDER BY e.performed_on DESC,e.id DESC LIMIT 1) AS result FROM measurement_project_targets t JOIN measurement_devices d ON d.id=t.device_id JOIN public_measurement_models m ON m.model_id=d.model_id JOIN measurement_org_units dep ON dep.id=d.department_id JOIN measurement_lookup_values cls ON cls.id=d.classification_id WHERE t.project_id=? AND t.removed_at IS NULL AND d.calibration_public=1 AND d.retired_at IS NULL ORDER BY dep.name,m.name,d.id LIMIT 201`).bind(project[1],project[1]).all()
  return targets.results.length>200?problem(413,'공개 대상이 많습니다.'):json({item,targets:targets.results})
 }
 return problem(404,'경로를 찾을 수 없습니다.')
}
