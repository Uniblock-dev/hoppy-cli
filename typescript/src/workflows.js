import { plainName,                   } from './workflowspec.js';
import { RUN_STATUSES } from './rules.js';

                             
export { BIDI, plainName } from './workflowspec.js';

                                     
export { RUN_STATUSES };
                                                      
                                                                                            
                                                                 
                                                                                                                                                                                                                           
                                                                                        
                                                          
                                                   
                                                                                                             
                           
                                                                                                                         
                                                                                       
              
                                                                                  
                       
                                                                         
                                           
                                 
                               
                                         
                                 
                                     
                                                                                                 
                
                  
                         
                                           
  
                                                                                                                            
                                                                             
                                                                                                                                     
export const SETUP_COMPUTERS = ['run', 'build']         ;
                                                             
                                                                                                                              
                                                                                          
                                                                                                                                                          
                                                              
                                                                                                                                              
                                                                                                                                                                                                                                                                                                              
                                                                                                                                                                                                                 
                                                                                         
                                                                                                                                                             

                                                                                                                   
                                                                                                                                                                                                        
                          
                                                                                                  
                                                                                                                                    
                                                                                                         
                           
                                                                                                                                                            
                                                                                                                                                              
  
                                                                                 
                                                                                                           
export const BUILDER_MILESTONE_LABELS                                   = {
  request_prepared: 'Prepared the builder request.',
  drafting: 'Writing the plan.',
  reply_checked: 'Checked the builder reply.',
};
                                                                                                                                                                                                                                       

                                                                                              

                                                                                                             
                                                                                                                                                 
                                                                                                        

                                                         
                                                                                                                                                      
                                                                                                                                                                

                                           
                                                                                                                                
                                                                                                             
                                        
                                
                                                                                           
                                                                                                  
                                                                                                   
  

                                                                                        
                                                                            
                             
                                                                                                                                                                   
  

                                                              

                                                                                   

export const WORKFLOW_RUN_STATUSES = RUN_STATUSES;
                                          
                                                         
          
                                                                                             
                           
                                
  
                                       
                                       
                                  
                                        
                                                  
                                            
                                    
                                                                                                                                   
                            
  
                                          
                                                   

export const cleanRun = (r             )              =>
  r && {
    ...r,
    folders: Object.fromEntries(
      Object.entries(r.folders ?? {}).map(([k, files]) => [k, (Array.isArray(files) ? files : []).map((f) => ({ ...f, name: plainName(f.name), path: plainName(f.path), note: f.note === null || f.note === undefined ? f.note : plainName(f.note) }))])
    ),
  };
export const cleanTrail = (t          )           => t && { ...t, file: plainName(t.file), note: plainName(t.note) };
export const cleanSample = (s        )         => s && { ...s, name: plainName(s.name) };
export const cleanView = (v              )               => v && { ...v, runs: (v.runs ?? []).map(cleanRun) };
export const cleanBuilder = (b             )              => b && { ...b, samples: (b.samples ?? []).map(cleanSample) };
export const cleanFolder = (f            )             => f && { ...f, path: plainName(f.path ?? ''), entries: (f.entries ?? []).map((e) => ({ ...e, name: plainName(e.name) })) };
