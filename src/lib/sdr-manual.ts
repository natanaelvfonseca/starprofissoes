import {z} from "zod";
export const sdrManualInput=z.discriminatedUnion("action",[
 z.object({action:z.literal("sendManual"),memberId:z.string().uuid(),requestId:z.string().uuid(),message:z.string().trim().min(1).max(1500)}).strict(),
 z.object({action:z.literal("resolveManual"),memberId:z.string().uuid(),messageId:z.string().uuid(),resolution:z.enum(["verified_sent","verified_not_sent"])}).strict()
]);
export type SdrManualInput=z.infer<typeof sdrManualInput>;
