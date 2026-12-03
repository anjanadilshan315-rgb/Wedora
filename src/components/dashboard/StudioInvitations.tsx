"use client";
import { useEffect,useState } from "react";
import Link from "next/link";
import { api,errorMessage } from "@/lib/api";
import { Card,Notice,primaryButton,secondaryButton } from "./ui";
interface Studio { id:string;plan:string;brideName:string;groomName:string;published:boolean;blocked:boolean;hasChanges:boolean;guestCount:number;attendingCount:number;inviteUrl:string }
export default function StudioInvitations(){
  const [items,setItems]=useState<Studio[]>([]);const [error,setError]=useState("");
  useEffect(()=>{let active=true;api<Studio[]>("/customer/studios").then(({data})=>active&&setItems(data)).catch(reason=>active&&setError(errorMessage(reason)));return()=>{active=false;};},[]);
  if(error)return <Notice tone="error">{error}</Notice>;
  if(!items.length)return null;
  return <section className="mb-8 space-y-4" aria-label="Your invitation studios"><h2 className="font-serif-luxury text-2xl font-bold">Your invitation studios</h2><div className="grid gap-4 lg:grid-cols-2">{items.map(item=><Card key={item.id} className="space-y-4 p-6"><div className="flex justify-between text-xs"><span className="font-semibold uppercase tracking-wider text-[#9A6F24]">{item.plan}</span><span>{item.blocked?'Blocked by admin':item.published?'Published':'Draft'}</span></div><h3 className="font-serif-luxury text-xl font-bold">{item.brideName} &amp; {item.groomName}</h3><p className="text-xs text-[#7D736A]">{item.guestCount} guests · {item.attendingCount} attending parties{item.hasChanges&&item.published?' · Unpublished changes':''}</p><div className="flex flex-wrap gap-3"><Link href={`/${item.plan}-invitation/dashboard`} className={primaryButton}>Manage invitation</Link><Link href={`/${item.plan}-invitation`} className={secondaryButton}>Edit design</Link>{item.published&&!item.blocked&&<a href={item.inviteUrl} target="_blank" rel="noopener noreferrer" className={secondaryButton}>View live</a>}</div></Card>)}</div></section>;
}
