"use client";
import { useParams } from "next/navigation";
import { AgentView } from "../_c/agent-view";

export default function AgentPage() { const { id } = useParams<{ id: string }>(); return <AgentView id={id} />; }
