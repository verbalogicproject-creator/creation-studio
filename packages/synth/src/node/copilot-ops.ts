// Shared declaration: extraction must not depend on the prompt builder that loads its artifact.
export const COPILOT_OPS = ["add_insert", "remove_insert", "move_insert", "add_branch", "set_params", "set_bypass", "set_key", "add_bus", "add_send", "set_send", "set_output", "set_pad_output", "apply_preset"] as const;
