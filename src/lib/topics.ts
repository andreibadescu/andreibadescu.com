import Activity from '@lucide/astro/icons/activity';
import Award from '@lucide/astro/icons/award';
import Blocks from '@lucide/astro/icons/blocks';
import Boxes from '@lucide/astro/icons/boxes';
import Bug from '@lucide/astro/icons/bug';
import Cloud from '@lucide/astro/icons/cloud';
import Cpu from '@lucide/astro/icons/cpu';
import Gauge from '@lucide/astro/icons/gauge';
import GitBranch from '@lucide/astro/icons/git-branch';
import Hexagon from '@lucide/astro/icons/hexagon';
import Layers from '@lucide/astro/icons/layers';
import LayoutGrid from '@lucide/astro/icons/layout-grid';
import LifeBuoy from '@lucide/astro/icons/life-buoy';
import MessagesSquare from '@lucide/astro/icons/messages-square';
import Network from '@lucide/astro/icons/network';
import Rocket from '@lucide/astro/icons/rocket';
import Route from '@lucide/astro/icons/route';
import ShieldCheck from '@lucide/astro/icons/shield-check';
import Terminal from '@lucide/astro/icons/terminal';
import Workflow from '@lucide/astro/icons/workflow';

/** One glyph per topic, ordered from specific to general. */
const icons = {
  Observability: Activity,
  OpenTelemetry: Workflow,
  SRE: Gauge,
  'Platform Engineering': Blocks,
  Cilium: Hexagon,
  eBPF: Cpu,
  Kernel: Cpu,
  'Gateway API': Route,
  Argo: GitBranch,
  Delivery: Rocket,
  Certifications: Award,
  Security: ShieldCheck,
  Messaging: MessagesSquare,
  Scheduling: LayoutGrid,
  Terraform: Layers,
  Azure: Cloud,
  AWS: Cloud,
  Cloud: Cloud,
  Networking: Network,
  Debugging: Bug,
  Reliability: LifeBuoy,
  Linux: Terminal,
  Kubernetes: Boxes,
};

/** The most specific topic wins: the list above runs from specific to general. */
export const topicIcon = (tags: string[]) => {
  const topic = (Object.keys(icons) as (keyof typeof icons)[]).find((t) => tags.includes(t));
  return topic ? icons[topic] : Boxes;
};
