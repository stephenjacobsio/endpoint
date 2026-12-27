import type { RequestDraft } from '../../types/workspace'
export const examples: RequestDraft[] = [
  {id:'shops',method:'GET',name:'Coffee shops',url:'{{baseUrl}}/api/shops',description:'List coffee shops in your local CafeLatte API.'},
  {id:'create',method:'POST',name:'Create shop',url:'{{baseUrl}}/api/shops',description:'Draft a new coffee shop.',body:'{\n  "name": "CafeLatte",\n  "city": "Valencia",\n  "open": true\n}'},
  {id:'update',method:'PUT',name:'Update shop',url:'{{baseUrl}}/api/shops/1',description:'Draft an update to a coffee shop.',body:'{\n  "name": "CafeLatte",\n  "city": "Valencia"\n}'},
  {id:'delete',method:'DELETE',name:'Delete shop',url:'{{baseUrl}}/api/shops/1',description:'Draft a deletion request.'},
]
export const exampleResponse=JSON.stringify([
  {id:1,name:'CafeLatte',city:'Valencia',address:'100 Main Street',rating:4.8,open:true},
  {id:2,name:'The Daily Grind',city:'Stevenson Ranch',address:'200 Main Street',rating:4.6,open:true},
],null,2)
