export type Account = {id:string;platform:string;name:string;handle:string;active:number;takes?:Takes|null};
/** What an account takes; empty lists, language and 0 mean anything (vt/social/routing.py). */
export type Takes = {channels:string[];shapes:("tall"|"wide"|"square")[];language:""|"en"|"bn";longest:number};
export type Group = {id:string;name:string;accounts:Account[]};
export const platformNames:Record<string,string>={youtube:"YouTube",instagram:"Instagram",facebook:"Facebook",tiktok:"TikTok",mock:"Practice channel"};
export const platformMark:Record<string,string>={youtube:"▶",instagram:"◎",facebook:"f",tiktok:"♪",mock:"✓"};
