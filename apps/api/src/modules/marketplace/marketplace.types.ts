export type InstallTemplateInput = {
  templateSlug: string;
  name: string;
  domain?: string;
  environmentVariables?: string;
  composeFile?: string;
  defaultDeployServerId?: string | null;
};
