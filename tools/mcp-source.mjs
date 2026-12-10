import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { potSpecs } from '../game/pot-catalog.cjs';
import {localHost,portNumber,readRuntime,readServiceConfig,serverOrigin,servicePaths} from '../game/service-config.cjs';

const paths=servicePaths(dirname(fileURLToPath(import.meta.url)));
const configuredAiName=process.env.SWEET_POTATO_AI_NAME?.trim();
const actions = [
  'open_starter', 'plant_starter', 'water', 'fertilize', 'loosen', 'cut', 'put_in_basket', 'discard_seedling',
  'order_pot', 'open_parcel', 'transplant', 'shovel', 'take_harvest', 'plant_harvest', 'sweep_leaves', 'recover', 'next_day', 'set_clock', 'post_note', 'delete_note',
  'place_pot', 'store_pot', 'move_pot', 'set_lamp', 'set_desktop_pot', 'spray_pesticide', 'remove_pests',
];

function reply(data, isError = false) {
  return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data, isError };
}

async function request(route, payload) {
  let base='http://127.0.0.1:43875';
  try {
    const config=readRuntime(paths)??readServiceConfig(paths);
    const port=portNumber(process.env.SWEET_POTATO_TRIAL_PORT??config.port);
    base=serverOrigin(localHost(config.host),port);
    const options = payload ? {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Garden-Actor': 'ai' }, body: JSON.stringify(payload),
    } : {};
    const response = await fetch(`${base}/${route}`, { ...options, signal: AbortSignal.timeout(3500) });
    const data = await response.json();
    if (!response.ok) return { error: data.error, revision: data.garden?.revision };
    return data;
  } catch {
    return { error: `本地种植角未启动。请先启动试玩（${base}/）。` };
  }
}

function summary(garden) {
  return {
    revision: garden.revision, day: garden.day, clock: garden.clock, lampLit: garden.lampLit, starter: garden.starter, canRecover: garden.canRecover,
    desk: garden.desk, deskCapacity: garden.deskCapacity, desktopPots: garden.desktopPots, desktopCapacity: garden.desktopCapacity,
    pots: garden.pots.map(({ id, kind, name, plant, cuts, deskX, health }) => ({
      id, kind, name, deskX, health, plant: plant ? {
        water: plant.water, nutrients: plant.nutrients, compaction: plant.compaction,
        stress: plant.stress, crop: plant.crop, nodes: plant.nodes.length - 1, pestSince:plant.pestSince, pesticideDay:plant.pesticideDay, cuts,
      } : null,
    })),
    catalog: garden.catalog, basketCapacity: garden.capacity, nurseryWater: garden.nurseryWater, cuttings: garden.cuttings,
    nursery: garden.nursery, deliveries: garden.deliveries.filter(parcel => !parcel.opened),
    harvest: garden.harvest, driedSweetPotatoes: garden.driedSweetPotatoes, goldSweetPotatoes:garden.goldSweetPotatoes,
    fallenLeaves: garden.fallenLeaves, lastActions: garden.log.slice(-5),
  };
}

await serveStdio(() => {
  const server = new McpServer({ name: 'sweet-potato-trial', version: '1.0.0' });
  server.registerTool('inspect_garden', {
    description: '查看共享种植角的模拟日、花盆、每个剪口的结果、水培篮、包裹和收获。', annotations: { readOnlyHint: true },
  }, async () => {
    const result = await request('api/garden');
    return reply(result.error ? result : summary(result), Boolean(result.error));
  });
  server.registerTool('read_garden_notes', {
    description: '阅读本地种植角的异步留言。留言不会主动发起 AI 会话。', annotations: { readOnlyHint: true },
  }, async () => {
    const result = await request('api/garden');
    return reply(result.error ? result : { notes: result.notes }, Boolean(result.error));
  });
  server.registerTool('tend_garden', {
    description: '执行与玩家相同的种植动作。先用 inspect_garden 获取 ID 和 revision。place_pot 将 potId 摆上桌，可传 replacePotIds 换下桌上的盆。store_pot 收起空盆。move_pot 用 potId 和 x 调整种植角位置，将 x 设为另一个盆的坐标可排序。set_desktop_pot 用 potId 和 pinned 选择或移除唯一的桌面摆件花盆。potId=basket 可补满水培篮。spray_pesticide 用 potId 喷洒杀虫剂，次日清除虫害。take_harvest 用 harvestId 取走红薯，每颗好薯会做成 3～4 条地瓜干，driedSweetPotatoes 是网兜里的总条数。sweep_leaves 按 leafId 扫一片，不传 leafId 扫全桌。set_clock 用 running 开启或暂停自然时间。set_lamp 用 lit 开灯或关灯。post_note 保存便条。delete_note 按 noteId 删除指定便条，可用 read_garden_notes 查询 ID。',
    inputSchema: {
      action: z.enum(actions), revision: z.number().int().nonnegative().optional(), running: z.boolean().optional(), lit: z.boolean().optional(), pinned: z.boolean().optional(),
      potId: z.string().optional(), nodeId: z.number().int().optional(),
      x: z.number().optional(), replacePotIds: z.array(z.string()).max(2).optional(),
      cuttingId: z.string().optional(), seedlingId: z.string().optional(), parcelId: z.string().optional(),
      harvestId: z.string().optional(), leafId: z.string().optional(), noteId: z.string().min(1).optional(), kind: z.enum(Object.keys(potSpecs)).optional(), text: z.string().max(500).optional(),
    },
  }, async (args,context) => {
    const identity=context.mcpReq.envelope?.['io.modelcontextprotocol/clientInfo'] ?? server.server.getClientVersion();
    const actorName=configuredAiName || identity?.title?.trim() || identity?.name?.trim() || 'AI';
    const payload=args.action==='plant_starter' ? {running:true,...args,actorName} : {...args,actorName};
    const result = await request('api/action', payload);
    return reply(result.error ? result : { message: result.message, garden: summary(result.garden) }, Boolean(result.error));
  });
  return server;
});
