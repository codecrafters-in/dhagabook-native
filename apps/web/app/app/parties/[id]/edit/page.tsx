"use client";
import { useParams } from "next/navigation";
import { PartyForm } from "../../_c/party-form";

export default function EditParty() { const { id } = useParams<{ id: string }>(); return <PartyForm id={id} />; }
