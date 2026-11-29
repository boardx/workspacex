import {AppShell} from '@/components/shell/app-shell';
import {WorkflowNav,WorkflowPage} from '@/components/workflow/workflow-nav';
import {ControlledSprintViewer} from '@/components/workflow/controlled-sprint-viewer';
export default function SprintProposalPage({params}:{params:{instanceId:string}}){return <AppShell previewRole={null} left={<WorkflowNav active="runs"/>}><WorkflowPage><ControlledSprintViewer instanceId={decodeURIComponent(params.instanceId)}/></WorkflowPage></AppShell>;}
