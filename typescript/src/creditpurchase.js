                                                                                     
                                 
                     
                  
                  
                                   
                                     
                                                     
  

                                                                                             
                                                                                                      
                                          
                                                            
                               
  

export const creditPurchaseAmount = (v         )              => typeof v === 'string' && /^\d+\.\d{2}$/.test(v);
const checkoutId = /^cs_(test|live)_[A-Za-z0-9_]{1,250}$/;
export const creditPurchaseId = (v         , testOnly = false)              =>
  typeof v === 'string' && checkoutId.test(v) && (!testOnly || v.startsWith('cs_test_'));
